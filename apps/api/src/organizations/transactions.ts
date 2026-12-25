import { type Database, Prisma } from '@pactly/database'
import type { MembershipRole } from '@pactly/contracts'
import { HttpError } from '../http-error.js'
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
