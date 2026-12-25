import type { Prisma } from '@pactly/database'
export async function findTagIds(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  tenantId: string,
  names: string[],
) {
  if (!names.length) return []
  const tags = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM tags
    WHERE tenant_id = ${tenantId}::uuid
      AND lower(name) IN (SELECT lower(n) FROM unnest(${names}::text[]) AS n)
  `
  return tags.map(({ id }) => id)
}

export async function replaceTags(
  tx: Prisma.TransactionClient,
  tenantId: string,
  contractId: string,
  names: string[],
) {
  await tx.contractTag.deleteMany({ where: { tenantId, contractId } })
  if (!names.length) return
  // Insert in a fixed order so concurrent writers cannot deadlock on new tags.
  await tx.$executeRaw`
    INSERT INTO tags (id, tenant_id, name)
    SELECT gen_random_uuid(), ${tenantId}::uuid, n
    FROM unnest(${names}::text[]) AS n
    ORDER BY lower(n)
    ON CONFLICT DO NOTHING
  `
  const tagIds = await findTagIds(tx, tenantId, names)
  await tx.contractTag.createMany({
    data: tagIds.map((tagId) => ({ tenantId, contractId, tagId })),
  })
}
