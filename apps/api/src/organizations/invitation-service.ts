import {
  acceptInvitationResponseSchema,
  invitationResponseSchema,
  invitationsResponseSchema,
  registerFromInvitationResponseSchema,
  type CreateInvitationRequest,
  type InvitationStatus,
  type RegisterFromInvitationRequest,
} from '@pactly/contracts'
import { Prisma, type Database } from '@pactly/database'
import {
  digestToken,
  hashPassword,
  newOpaqueToken,
} from '../auth/credentials.js'
import { HttpError } from '../http-error.js'
import { lockOrganization, withOrganizationOwner } from './transactions.js'

const invitationLifetime = 7 * 24 * 60 * 60 * 1000
const invitationSelect = {
  id: true,
  tenantId: true,
  email: true,
  role: true,
  invitedById: true,
  createdAt: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
} as const
type Invitation = Prisma.InvitationGetPayload<{
  select: typeof invitationSelect
}>
type Lifecycle = Pick<Invitation, 'expiresAt' | 'acceptedAt' | 'revokedAt'>

export function invitationStatus(
  invitation: Lifecycle,
  now: Date,
): InvitationStatus {
  if (invitation.acceptedAt) return 'accepted'
  if (invitation.revokedAt) return 'revoked'
  return invitation.expiresAt <= now ? 'expired' : 'pending'
}

function serializeInvitation(invitation: Invitation, now: Date) {
  return {
    ...invitation,
    status: invitationStatus(invitation, now),
    createdAt: invitation.createdAt.toISOString(),
    expiresAt: invitation.expiresAt.toISOString(),
    acceptedAt: invitation.acceptedAt?.toISOString() ?? null,
    revokedAt: invitation.revokedAt?.toISOString() ?? null,
  }
}

function invalidInvitation() {
  return new HttpError(400, 'Invalid or unavailable invitation')
}

export function createInvitationService(
  db: Database,
  send: (email: string, subject: string, text: string) => Promise<void>,
) {
  function findInvitation(tokenHash: string) {
    return db.invitation.findUnique({
      where: { tokenHash },
      select: invitationSelect,
    })
  }

  async function consume<T>(
    tokenHash: string,
    candidate: Invitation,
    redeem: (
      tx: Prisma.TransactionClient,
      invitation: Invitation,
      now: Date,
    ) => Promise<T>,
  ): Promise<T> {
    return db.$transaction(
      async (tx) => {
        if (!(await lockOrganization(tx, candidate.tenantId)))
          throw invalidInvitation()
        const invitation = await tx.invitation.findUnique({
          where: {
            tenantId_id: { tenantId: candidate.tenantId, id: candidate.id },
            tokenHash,
          },
          select: invitationSelect,
        })
        const now = new Date()
        if (!invitation || invitationStatus(invitation, now) !== 'pending')
          throw invalidInvitation()
        await tx.invitation.update({
          where: {
            tenantId_id: { tenantId: invitation.tenantId, id: invitation.id },
          },
          data: { acceptedAt: now },
        })
        return redeem(tx, invitation, now)
      },
      { isolationLevel: 'ReadCommitted' },
    )
  }

  return {
    async create(
      tenantId: string,
      actorId: string,
      { email, role }: CreateInvitationRequest,
    ) {
      const { token, digest } = newOpaqueToken()
      const { response, organizationName } = await withOrganizationOwner(
        db,
        tenantId,
        actorId,
        async (tx) => {
          const now = new Date()
          const member = await tx.membership.findFirst({
            where: { tenantId, user: { email } },
            select: { id: true },
          })
          if (member)
            throw new HttpError(409, 'This email already belongs to a member')
          const pending = await tx.invitation.findFirst({
            where: {
              tenantId,
              email,
              expiresAt: { gt: now },
              acceptedAt: null,
              revokedAt: null,
            },
            select: { id: true },
          })
          if (pending)
            throw new HttpError(
              409,
              'This email already has a pending invitation',
            )
          const invitation = await tx.invitation.create({
            data: {
              tenantId,
              email,
              role,
              tokenHash: digest,
              invitedById: actorId,
              expiresAt: new Date(now.getTime() + invitationLifetime),
            },
            select: {
              ...invitationSelect,
              organization: { select: { name: true } },
            },
          })
          const { organization, ...record } = invitation
          return {
            response: invitationResponseSchema.parse({
              invitation: serializeInvitation(record, now),
            }),
            organizationName: organization.name,
          }
        },
      )
      // Commit first. A delivery failure leaves an invitation the Owner can revoke.
      void send(
        email,
        'Pactly organization invitation',
        `You were invited to join ${organizationName} as ${role}. This invitation expires in seven days.\n\nInvitation code: ${token}\n`,
      ).catch(() => process.stderr.write('Invitation email delivery failed\n'))
      return response
    },

    list(tenantId: string, actorId: string) {
      return withOrganizationOwner(db, tenantId, actorId, async (tx) => {
        const invitations = await tx.invitation.findMany({
          where: { tenantId },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          select: invitationSelect,
        })
        const now = new Date()
        return invitationsResponseSchema.parse({
          invitations: invitations.map((invitation) =>
            serializeInvitation(invitation, now),
          ),
        })
      })
    },

    revoke(
      tenantId: string,
      actorId: string,
      invitationId: string,
    ): Promise<void> {
      return withOrganizationOwner(db, tenantId, actorId, async (tx) => {
        const where = { tenantId_id: { tenantId, id: invitationId } }
        const invitation = await tx.invitation.findUnique({
          where,
          select: invitationSelect,
        })
        if (!invitation) throw new HttpError(404, 'Invitation not found')
        const now = new Date()
        if (invitationStatus(invitation, now) !== 'pending')
          throw new HttpError(409, 'Invitation is no longer pending')
        await tx.invitation.update({ where, data: { revokedAt: now } })
      })
    },

    async accept(token: string, userId: string) {
      const tokenHash = digestToken(token)
      const candidate = await findInvitation(tokenHash)
      if (!candidate) throw invalidInvitation()
      return consume(tokenHash, candidate, async (tx, invitation) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { email: true, emailVerifiedAt: true },
        })
        if (!user?.emailVerifiedAt || user.email !== invitation.email) {
          throw new HttpError(
            403,
            'Invitation requires a matching verified email address',
          )
        }
        const tenantId = invitation.tenantId
        const membership = await tx.membership.upsert({
          where: { tenantId_userId: { tenantId, userId } },
          create: { tenantId, userId, role: invitation.role },
          update: {},
          select: { role: true },
        })
        return acceptInvitationResponseSchema.parse({
          organizationId: tenantId,
          role: membership.role,
        })
      })
    },

    async register({ token, name, password }: RegisterFromInvitationRequest) {
      const tokenHash = digestToken(token)
      const candidate = await findInvitation(tokenHash)
      if (!candidate || invitationStatus(candidate, new Date()) !== 'pending')
        throw invalidInvitation()
      const passwordHash = await hashPassword(password)
      return consume(tokenHash, candidate, async (tx, invitation, now) => {
        const user = await tx.user
          .create({
            data: {
              email: invitation.email,
              emailVerifiedAt: now,
              name,
              passwordHash,
            },
            select: { id: true, name: true, email: true },
          })
          .catch((error: unknown) => {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === 'P2002'
            ) {
              throw new HttpError(
                409,
                'This invitation requires an existing account to sign in',
              )
            }
            throw error
          })
        await tx.membership.create({
          data: {
            tenantId: invitation.tenantId,
            userId: user.id,
            role: invitation.role,
          },
        })
        return registerFromInvitationResponseSchema.parse({
          user,
          organizationId: invitation.tenantId,
          role: invitation.role,
        })
      })
    },
  }
}
