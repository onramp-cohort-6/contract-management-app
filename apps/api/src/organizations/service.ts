import type { Database, Prisma } from '@pactly/database'
import {
  organizationMemberResponseSchema,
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
    select: { role: true },
  })
  if (!member) throw new HttpError(404, 'Membership not found')
  return member
}

async function requireAnotherOwner(
  tx: Prisma.TransactionClient,
  tenantId: string,
  membershipId: string,
) {
  const remaining = await tx.membership.findFirst({
    where: { tenantId, role: 'owner', id: { not: membershipId } },
    select: { id: true },
  })
  if (!remaining)
    throw new HttpError(409, 'An organization must have at least one owner')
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

export function createOrganizationService(db: Database) {
  function asOwner<T>(
    tenantId: string,
    actorId: string,
    mutate: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return db.$transaction(
      async (tx) => {
        // Serialize tenant writes before reading current authority or counting owners.
        const [organization] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM organizations
        WHERE id = ${tenantId}::uuid AND deleted_at IS NULL
        FOR UPDATE
      `
        if (!organization) throw new HttpError(404, 'Organization not found')
        const actor = await tx.membership.findUnique({
          where: { tenantId_userId: { tenantId, userId: actorId } },
          select: { role: true },
        })
        if (!actor) throw new HttpError(404, 'Organization not found')
        if (actor.role !== 'owner')
          throw new HttpError(403, 'Insufficient organization permissions')
        return mutate(tx)
      },
      { isolationLevel: 'ReadCommitted' },
    )
  }

  return {
    create(userId: string, input: CreateOrganizationRequest) {
      return createOwnedOrganization(db, userId, input)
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

    async findAccessible(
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
    },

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
      return asOwner(tenantId, actorId, async (tx) => {
        const member = await targetMembership(tx, tenantId, membershipId)
        if (member.role === 'owner' && role !== 'owner') {
          await requireAnotherOwner(tx, tenantId, membershipId)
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
      return asOwner(tenantId, actorId, async (tx) => {
        const member = await targetMembership(tx, tenantId, membershipId)
        if (member.role === 'owner')
          await requireAnotherOwner(tx, tenantId, membershipId)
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
      return asOwner(tenantId, actorId, async (tx) => {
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
