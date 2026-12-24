import { type Database, Prisma } from '@pactly/database'
import {
  organizationMemberResponseSchema,
  organizationSchema,
  type CreateOrganizationIntent,
  type CreateOrganizationRequest,
  type MembershipRole,
  type OrganizationMember,
  type OrganizationSummary,
  type UpdateOrganizationRequest,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'

const organizationSelect = { id: true, name: true, description: true } as const
const membershipSelect = {
  role: true,
  organization: { select: organizationSelect },
} as const
const memberSelect = {
  id: true,
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, email: true } },
} as const

function memberResponse(
  member: Prisma.MembershipGetPayload<{ select: typeof memberSelect }>,
): OrganizationMember {
  return { ...member, joinedAt: member.joinedAt.toISOString() }
}

async function targetMembership(
  tx: Prisma.TransactionClient,
  tenantId: string,
  membershipId: string,
) {
  const member = await tx.membership.findUnique({
    where: { tenantId_id: { tenantId, id: membershipId } },
    select: { role: true, userId: true },
  })
  if (!member) throw new HttpError(404, 'Membership not found')
  return member
}

async function prepareOwnerOffboarding(
  tx: Prisma.TransactionClient,
  tenantId: string,
  membershipId: string,
  userId: string,
) {
  const remaining = await tx.membership.findFirst({
    where: { tenantId, role: 'owner', id: { not: membershipId } },
    select: { id: true },
  })
  if (!remaining)
    throw new HttpError(409, 'An organization must have at least one owner')

  const now = new Date()
  await tx.invitation.updateMany({
    where: {
      tenantId,
      invitedById: userId,
      expiresAt: { gt: now },
      acceptedAt: null,
      revokedAt: null,
    },
    data: { revokedAt: now },
  })
}

export async function createOwnedOrganization(
  db: Pick<Database, 'organization'>,
  userId: string,
  input: CreateOrganizationRequest,
) {
  const role = 'owner' as const
  const organization = await db.organization.create({
    data: {
      name: input.name,
      description: input.description,
      memberships: { create: { userId, role } },
    },
    select: organizationSelect,
  })
  return { ...organization, role }
}

export async function lockOrganization(
  tx: Prisma.TransactionClient,
  tenantId: string,
  mode: 'update' | 'share' = 'update',
) {
  // Exclusive locks serialize tenant administration. Shared locks let resource
  // writes run together while role changes and organization updates wait.
  const lock = mode === 'share' ? Prisma.sql`FOR SHARE` : Prisma.sql`FOR UPDATE`
  const [organization] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM organizations
        WHERE id = ${tenantId}::uuid AND deleted_at IS NULL
        ${lock}
      `
  return Boolean(organization)
}

export function withOrganizationRole<T>(
  db: Database,
  tenantId: string,
  actorId: string,
  { roles, lock }: { roles: MembershipRole[]; lock: 'update' | 'share' },
  mutate: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return db.$transaction(
    async (tx) => {
      if (!(await lockOrganization(tx, tenantId, lock)))
        throw new HttpError(404, 'Organization not found')
      const actor = await tx.membership.findUnique({
        where: { tenantId_userId: { tenantId, userId: actorId } },
        select: { role: true },
      })
      if (!actor) throw new HttpError(404, 'Organization not found')
      if (!roles.includes(actor.role))
        throw new HttpError(403, 'Insufficient organization permissions')
      return mutate(tx)
    },
    { isolationLevel: 'ReadCommitted' },
  )
}

export function withOrganizationOwner<T>(
  db: Database,
  tenantId: string,
  actorId: string,
  mutate: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return withOrganizationRole(
    db,
    tenantId,
    actorId,
    { roles: ['owner'], lock: 'update' },
    mutate,
  )
}

export function createOrganizationService(db: Database) {
  async function findAccessible(
    userId: string,
    tenantId: string,
  ): Promise<OrganizationSummary | null> {
    const membership = await db.membership.findUnique({
      where: {
        tenantId_userId: { tenantId, userId },
        organization: { deletedAt: null },
      },
      select: membershipSelect,
    })
    if (!membership) return null
    return { ...membership.organization, role: membership.role }
  }

  return {
    async create(userId: string, input: CreateOrganizationIntent) {
      const { requestId, name, description } = input
      try {
        const organization = await db.$transaction(async (tx) => {
          const created = await createOwnedOrganization(tx, userId, input)
          await tx.organizationCreation.create({
            data: {
              userId,
              requestId,
              organizationId: created.id,
              name,
              description,
            },
          })
          return organizationSchema.parse(created)
        })
        return { organization, created: true }
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        )
          throw error

        // PostgreSQL waits for the winning transaction before rejecting the
        // duplicate, so its organization and membership are now visible.
        const existing = await db.organizationCreation.findUnique({
          where: { userId_requestId: { userId, requestId } },
        })
        if (!existing) throw error
        if (
          existing.name !== name ||
          existing.description !== (description ?? null)
        )
          throw new HttpError(
            409,
            'This organization creation request already has different details',
            'organization_creation_conflict',
          )
        const organization = await findAccessible(
          userId,
          existing.organizationId,
        )
        if (!organization)
          throw new HttpError(
            404,
            'Organization not found',
            'organization_creation_unavailable',
          )
        return { organization, created: false }
      }
    },

    async list(userId: string): Promise<OrganizationSummary[]> {
      const memberships = await db.membership.findMany({
        where: { userId, organization: { deletedAt: null } },
        orderBy: [{ organization: { name: 'asc' } }, { tenantId: 'asc' }],
        select: membershipSelect,
      })
      return memberships.map(({ organization, role }) => ({
        ...organization,
        role,
      }))
    },

    findAccessible,

    async listMembers(
      tenantId: string,
      actorId: string,
    ): Promise<OrganizationMember[]> {
      const members = await db.membership.findMany({
        where: {
          tenantId,
          organization: {
            deletedAt: null,
            memberships: { some: { userId: actorId } },
          },
        },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: memberSelect,
      })
      if (!members.length) throw new HttpError(404, 'Organization not found')
      return members.map(memberResponse)
    },

    changeMemberRole(
      tenantId: string,
      actorId: string,
      membershipId: string,
      role: MembershipRole,
    ): Promise<{ member: OrganizationMember }> {
      return withOrganizationOwner(db, tenantId, actorId, async (tx) => {
        const member = await targetMembership(tx, tenantId, membershipId)
        if (member.role === 'owner' && role !== 'owner') {
          await prepareOwnerOffboarding(
            tx,
            tenantId,
            membershipId,
            member.userId,
          )
        }
        const updated = await tx.membership.update({
          where: { tenantId_id: { tenantId, id: membershipId } },
          data: { role },
          select: memberSelect,
        })
        return organizationMemberResponseSchema.parse({
          member: memberResponse(updated),
        })
      })
    },

    removeMember(
      tenantId: string,
      actorId: string,
      membershipId: string,
    ): Promise<void> {
      return withOrganizationOwner(db, tenantId, actorId, async (tx) => {
        const member = await targetMembership(tx, tenantId, membershipId)
        if (member.role === 'owner')
          await prepareOwnerOffboarding(
            tx,
            tenantId,
            membershipId,
            member.userId,
          )
        await tx.membership.delete({
          where: { tenantId_id: { tenantId, id: membershipId } },
        })
      })
    },

    updateSettings(
      tenantId: string,
      actorId: string,
      { name, description }: UpdateOrganizationRequest,
    ): Promise<OrganizationSummary> {
      return withOrganizationOwner(db, tenantId, actorId, async (tx) => {
        const updated = await tx.organization.update({
          where: { id: tenantId },
          data: { name, description },
          select: organizationSelect,
        })
        return { ...updated, role: 'owner' }
      })
    },
  }
}
