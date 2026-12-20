import type { Database } from '@pactly/database'
import type {
  CreateOrganizationRequest,
  OrganizationSummary,
} from '@pactly/contracts'

const organizationSelect = { id: true, name: true, description: true } as const
const membershipSelect = {
  role: true,
  organization: { select: organizationSelect },
} as const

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
  }
}
