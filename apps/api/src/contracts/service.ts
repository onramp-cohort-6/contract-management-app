import { createHash } from 'node:crypto'
import { type Database, Prisma } from '@pactly/database'
import {
  contractDatesInOrder,
  contractListResponseSchema,
  type ContractListQuery,
  type ContractRecord,
  type ContractStatus,
  type CreateContractRequest,
  type MembershipRole,
  type UpdateContractRequest,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
import { withOrganizationRole } from '../organizations/transactions.js'
import {
  summarySelect,
  visibleContracts,
  fromDate,
  toDate,
  summaryResponse,
  detailResponse,
  readContract,
} from './records.js'
import { appendDocument, currentDocument } from './documents.js'
import { replaceTags } from './tags.js'
import { contractFilter, contractOrder } from './filters.js'
import { replayCreation } from './creation-replay.js'
import { resolveContractStatus, utcToday } from './status.js'

export const contractWriters: MembershipRole[] = ['owner', 'editor']
export const contractRemovers: MembershipRole[] = ['owner']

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

export function createContractService(db: Database) {
  return {
    async list(tenantId: string, query: ContractListQuery) {
      const { page, pageSize } = query
      const where = await contractFilter(db, tenantId, query)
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

    document: (tenantId: string, contractId: string) =>
      currentDocument(db, tenantId, contractId),

    async create(
      tenantId: string,
      actorId: string,
      {
        requestId,
        tags,
        document,
        documentUploadId,
        ...input
      }: CreateContractRequest & { requestId?: string },
    ) {
      const creationDigest = requestId
        ? createHash('sha256')
            .update(
              JSON.stringify({ ...input, tags, document, documentUploadId }),
            )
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
            if (document)
              await appendDocument(
                tx,
                tenantId,
                id,
                actorId,
                document,
                documentUploadId,
              )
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
            return replayCreation(
              tx,
              tenantId,
              actorId,
              requestId,
              creationDigest,
              error,
            )
          },
        )
      }
    },

    update(
      tenantId: string,
      actorId: string,
      contractId: string,
      {
        version,
        tags,
        document,
        documentUploadId,
        ...changes
      }: UpdateContractRequest,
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
          if (document)
            await appendDocument(
              tx,
              tenantId,
              contractId,
              actorId,
              document,
              documentUploadId,
            )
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
