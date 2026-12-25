import type { Prisma } from '@pactly/database'
import type { ContractListQuery } from '@pactly/contracts'
import { visibleContracts, toDate } from './records.js'
import { findTagIds } from './tags.js'
// Prisma leaves LIKE wildcards in search text unescaped.
function literalSearch(value: string) {
  return value.replace(/[\\%_]/g, '\\$&')
}

export function contractOrder(
  sort: ContractListQuery['sort'],
  direction: ContractListQuery['direction'],
): Prisma.ContractOrderByWithRelationInput[] {
  const order: Prisma.ContractOrderByWithRelationInput = {
    title: { title: direction },
    expiryDate: { expiryDate: { sort: direction, nulls: 'last' as const } },
    updated: { updatedAt: direction },
  }[sort]
  return [order, { id: 'asc' }]
}

export async function contractFilter(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  tenantId: string,
  query: ContractListQuery,
) {
  const { search, status, tag, expiryFrom, expiryTo } = query
  const contains = {
    contains: literalSearch(search),
    mode: 'insensitive' as const,
  }
  const where: Prisma.ContractWhereInput = {
    ...visibleContracts(tenantId),
    status,
    ...(search && {
      OR: [{ title: contains }, { counterparty: contains }],
    }),
    ...(tag.length && {
      tags: {
        some: { tagId: { in: await findTagIds(db, tenantId, tag) } },
      },
    }),
    ...((expiryFrom || expiryTo) && {
      expiryDate: {
        gte: toDate(expiryFrom) ?? undefined,
        lte: toDate(expiryTo) ?? undefined,
      },
    }),
  }
  return where
}
