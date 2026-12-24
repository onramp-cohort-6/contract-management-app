import { createHash } from 'node:crypto'
import { type Database, Prisma } from '@pactly/database'
import {
  contractDatesInOrder,
  contractListResponseSchema,
  contractResponseSchema,
  type ContractListQuery,
  type ContractRecord,
  type ContractStatus,
  type ContractSummary,
  type CreateContractRequest,
  type MembershipRole,
  type UpdateContractRequest,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
import { withOrganizationRole } from '../organizations/service.js'
import { resolveContractStatus, utcToday } from './status.js'

export const contractWriters: MembershipRole[] = ['owner', 'editor']
export const contractRemovers: MembershipRole[] = ['owner']

const summarySelect = {
  id: true,
  title: true,
  counterparty: true,
  status: true,
  effectiveDate: true,
  expiryDate: true,
  value: true,
  currency: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  tags: {
    select: { tag: { select: { name: true } } },
    orderBy: { tag: { name: 'asc' } },
  },
} satisfies Prisma.ContractSelect
const detailSelect = {
  ...summarySelect,
  paymentTerms: true,
  renewalTerms: true,
  notes: true,
  statusHistory: {
    select: {
      id: true,
      previousStatus: true,
      newStatus: true,
      changedAt: true,
      changedBy: { select: { id: true, name: true } },
    },
    orderBy: { contractVersion: 'asc' },
  },
} satisfies Prisma.ContractSelect

type SummaryRow = Prisma.ContractGetPayload<{ select: typeof summarySelect }>
type DetailRow = Prisma.ContractGetPayload<{ select: typeof detailSelect }>

// Every contract query starts here so that none can omit the tenant or return
// a deleted record.
function visibleContracts(tenantId: string) {
  return { tenantId, deletedAt: null } satisfies Prisma.ContractWhereInput
}

function fromDate(date: Date | null) {
  return date && date.toISOString().slice(0, 10)
}

function toDate(date: string | null | undefined) {
  return date ? new Date(`${date}T00:00:00.000Z`) : date
}

function summaryResponse(row: SummaryRow): ContractSummary {
  return {
    id: row.id,
    title: row.title,
    counterparty: row.counterparty,
    status: row.status,
    effectiveDate: fromDate(row.effectiveDate),
    expiryDate: fromDate(row.expiryDate),
    value: row.value && row.value.toFixed(),
    currency: row.currency,
    tags: row.tags.map(({ tag }) => tag.name),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function detailResponse(row: DetailRow): ContractRecord {
  const { contract } = contractResponseSchema.parse({
    contract: {
      ...summaryResponse(row),
      paymentTerms: row.paymentTerms,
      renewalTerms: row.renewalTerms,
      notes: row.notes,
      history: row.statusHistory.map((change) => ({
        ...change,
        changedAt: change.changedAt.toISOString(),
      })),
    },
  })
  return contract
}

async function readContract(
  db: Pick<Prisma.TransactionClient, 'contract'>,
  tenantId: string,
  contractId: string,
) {
  const row = await db.contract.findFirst({
    where: { ...visibleContracts(tenantId), id: contractId },
    select: detailSelect,
  })
  if (!row) throw new HttpError(404, 'Contract not found')
  return row
}

// A waiting writer must compare against the revision that won the row lock.
async function lockContract(
  tx: Prisma.TransactionClient,
  tenantId: string,
  contractId: string,
  version: number,
) {
  const [current] = await tx.$queryRaw<{ version: number }[]>`
    SELECT version FROM contracts
    WHERE tenant_id = ${tenantId}::uuid AND id = ${contractId}::uuid
      AND deleted_at IS NULL
    FOR UPDATE
  `
  if (!current) throw new HttpError(404, 'Contract not found')
  if (current.version !== version)
    throw new HttpError(
      409,
      'This contract was changed by someone else',
      'contract_version_conflict',
    )
}

// PostgreSQL folds case on both sides, matching the unique index on
// (tenant_id, lower(name)).
async function findTagIds(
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

async function replaceTags(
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

async function recordStatus(
  tx: Prisma.TransactionClient,
  change: {
    tenantId: string
    contractId: string
    contractVersion: number
    previousStatus: ContractStatus | null
    newStatus: ContractStatus
    changedById: string | null
  },
) {
  if (change.previousStatus !== change.newStatus)
    await tx.contractStatusHistory.create({
      data: { ...change, changedAt: new Date() },
    })
}

// Prisma leaves LIKE wildcards in search text unescaped.
function literalSearch(value: string) {
  return value.replace(/[\\%_]/g, '\\$&')
}

function contractOrder(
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

export function createContractService(db: Database) {
  return {
    async list(tenantId: string, query: ContractListQuery) {
      const { search, status, tag, expiryFrom, expiryTo, page, pageSize } =
        query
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
      // One snapshot keeps the total consistent with the returned page.
      const [rows, total] = await db.$transaction(
        [
          db.contract.findMany({
            where,
            select: summarySelect,
            orderBy: contractOrder(query.sort, query.direction),
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
          db.contract.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return contractListResponseSchema.parse({
        contracts: rows.map(summaryResponse),
        total,
        page,
        pageSize,
      })
    },

    async get(tenantId: string, contractId: string) {
      // Prisma can fetch tags and history separately from the contract row.
      const row = await db.$transaction(
        (tx) => readContract(tx, tenantId, contractId),
        { isolationLevel: 'RepeatableRead' },
      )
      return detailResponse(row)
    },

    async create(
      tenantId: string,
      actorId: string,
      {
        requestId,
        tags,
        ...input
      }: CreateContractRequest & { requestId?: string },
    ) {
      const creationDigest = requestId
        ? createHash('sha256')
            .update(JSON.stringify({ ...input, tags }))
            .digest('hex')
        : undefined
      const access = { roles: contractWriters, lock: 'share' as const }
      try {
        const contract = await withOrganizationRole(
          db,
          tenantId,
          actorId,
          access,
          async (tx) => {
            const { status, expiredBySystem } = resolveContractStatus(
              input.status,
              input.expiryDate ?? null,
              utcToday(),
            )
            const { id, version } = await tx.contract.create({
              data: {
                ...input,
                tenantId,
                createdById: actorId,
                creationRequestId: requestId,
                creationDigest,
                status,
                effectiveDate: toDate(input.effectiveDate),
                expiryDate: toDate(input.expiryDate),
              },
              select: { id: true, version: true },
            })
            await replaceTags(tx, tenantId, id, tags)
            await recordStatus(tx, {
              tenantId,
              contractId: id,
              contractVersion: version,
              previousStatus: null,
              newStatus: status,
              changedById: expiredBySystem ? null : actorId,
            })
            return detailResponse(await readContract(tx, tenantId, id))
          },
        )
        return { contract, created: true }
      } catch (error) {
        if (
          !requestId ||
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        )
          throw error
        // The losing insert rolls back. Recheck authority before reading the winner.
        return withOrganizationRole(
          db,
          tenantId,
          actorId,
          access,
          async (tx) => {
            // Keep edits and deletion out of the gap between Prisma's row and
            // relation reads. Concurrent replays can share this lock.
            const [existing] = await tx.$queryRaw<
              { id: string; creationDigest: string; deletedAt: Date | null }[]
            >`
              SELECT id, creation_digest AS "creationDigest", deleted_at AS "deletedAt"
              FROM contracts
              WHERE tenant_id = ${tenantId}::uuid
                AND created_by = ${actorId}::uuid
                AND creation_request_id = ${requestId}::uuid
              FOR SHARE
            `
            if (!existing) throw error
            if (existing.creationDigest !== creationDigest)
              throw new HttpError(
                409,
                'This creation request already has different details',
                'contract_creation_conflict',
              )
            if (existing.deletedAt)
              throw new HttpError(
                404,
                'The contract was deleted',
                'contract_creation_unavailable',
              )
            const contract = detailResponse(
              await readContract(tx, tenantId, existing.id),
            )
            return { contract, created: false }
          },
        )
      }
    },

    update(
      tenantId: string,
      actorId: string,
      contractId: string,
      { version, tags, ...changes }: UpdateContractRequest,
    ): Promise<ContractRecord> {
      return withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles: contractWriters, lock: 'share' },
        async (tx) => {
          await lockContract(tx, tenantId, contractId, version)
          const current = await readContract(tx, tenantId, contractId)

          // The request may hold only one side of a pair, so check the result.
          const merged = {
            status: current.status,
            effectiveDate: fromDate(current.effectiveDate),
            expiryDate: fromDate(current.expiryDate),
            value: current.value && current.value.toFixed(),
            currency: current.currency,
            ...definedOnly(changes),
          }
          if (!contractDatesInOrder(merged))
            throw new HttpError(
              400,
              'Expiry date must not be earlier than the effective date',
            )
          if (merged.value && !merged.currency)
            throw new HttpError(400, 'Choose a currency for the contract value')

          const { status, expiredBySystem } = resolveContractStatus(
            merged.status,
            merged.expiryDate,
            utcToday(),
          )
          const updated = await tx.contract.update({
            where: { tenantId_id: { tenantId, id: contractId } },
            data: {
              ...changes,
              status,
              effectiveDate: toDate(changes.effectiveDate),
              expiryDate: toDate(changes.expiryDate),
              version: { increment: 1 },
            },
            select: { version: true },
          })
          if (tags) await replaceTags(tx, tenantId, contractId, tags)
          await recordStatus(tx, {
            tenantId,
            contractId,
            contractVersion: updated.version,
            previousStatus: current.status,
            newStatus: status,
            changedById: expiredBySystem ? null : actorId,
          })
          return detailResponse(await readContract(tx, tenantId, contractId))
        },
      )
    },

    remove(
      tenantId: string,
      actorId: string,
      contractId: string,
      version: number,
    ): Promise<void> {
      return withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles: contractRemovers, lock: 'share' },
        async (tx) => {
          await lockContract(tx, tenantId, contractId, version)
          await tx.contract.update({
            where: { tenantId_id: { tenantId, id: contractId } },
            data: { deletedAt: new Date(), version: { increment: 1 } },
            select: { id: true },
          })
        },
      )
    },

    // Only tags in use, so the filter menu never offers an empty result.
    async listTags(tenantId: string): Promise<string[]> {
      const tags = await db.tag.findMany({
        where: {
          tenantId,
          contracts: { some: { contract: visibleContracts(tenantId) } },
        },
        orderBy: { name: 'asc' },
        select: { name: true },
      })
      return tags.map(({ name }) => name)
    },
  }
}

function definedOnly<T extends object>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> }
}
