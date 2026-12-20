import { Prisma, type Database } from '@pactly/database'
import type {
  CreateOrganizationRequest,
  OrganizationSummary,
  RegisterRequest,
} from '@pactly/contracts'
import { hashPassword } from '../auth/credentials.js'
import { HttpError } from '../http-error.js'

const organizationSelect = { id: true, name: true, description: true } as const
const membershipSelect = {
  role: true,
  organization: { select: organizationSelect },
} as const

async function createOwnedOrganization(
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
    async register(input: RegisterRequest) {
      const passwordHash = await hashPassword(input.password)
      return db.$transaction(async (tx) => {
        const user = await tx.user
          .create({
            data: { email: input.email, name: input.name, passwordHash },
            select: { id: true, email: true, name: true },
          })
          .catch((error: unknown) => {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === 'P2002'
            ) {
              throw new HttpError(
                409,
                'An account with this email already exists',
              )
            }
            throw error
          })
        const organization = await createOwnedOrganization(
          tx,
          user.id,
          input.organization,
        )
        return { user, organization }
      })
    },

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
