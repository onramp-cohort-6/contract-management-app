import { aiAnalysisStateSchema } from '@pactly/contracts'
import { Prisma } from '@pactly/database'
import { contractWriters } from '../contracts/service.js'
import { visibleContracts } from '../contracts/records.js'

export type AnalysisTransaction = Prisma.TransactionClient
export type AnalysisTarget = Readonly<{ tenantId: string; analysisId: string }>

export async function lockAnalysisContract(
  tx: AnalysisTransaction,
  tenantId: string,
  contractId: string,
  mode: 'share' | 'update',
) {
  const lock = mode === 'share' ? Prisma.sql`FOR SHARE` : Prisma.sql`FOR UPDATE`
  const [contract] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM contracts
    WHERE tenant_id = ${tenantId}::uuid AND id = ${contractId}::uuid AND deleted_at IS NULL
    ${lock}
  `
  return contract
}

export async function databaseTime(tx: AnalysisTransaction) {
  const [row] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp() AS now`
  return row.now
}

const analysisDocumentSelect = {
  id: true,
  versionNumber: true,
  contentText: true,
  processingStatus: true,
} satisfies Prisma.ContractDocumentVersionSelect

export function findDocument(
  tx: AnalysisTransaction,
  tenantId: string,
  contractId: string,
  id?: string,
): Promise<Prisma.ContractDocumentVersionGetPayload<{
  select: typeof analysisDocumentSelect
}> | null> {
  return tx.contractDocumentVersion.findFirst({
    where: { tenantId, contractId, id, contract: visibleContracts(tenantId) },
    orderBy: { versionNumber: 'desc' },
    select: analysisDocumentSelect,
  })
}

export async function requesterCanWrite(
  tx: AnalysisTransaction,
  tenantId: string,
  userId: string,
) {
  const membership = await tx.membership.findUnique({
    where: { tenantId_userId: { tenantId, userId } },
    select: { role: true },
  })
  return Boolean(membership && contractWriters.includes(membership.role))
}

export const activeAnalysisStatuses = ['pending', 'processing'] as const
export const firstClaimMs = 3_600_000

export function deadlinePassed(
  run: { createdAt: Date; runDeadlineAt: Date | null },
  now: Date,
) {
  return run.runDeadlineAt
    ? run.runDeadlineAt <= now
    : run.createdAt.getTime() + firstClaimMs <= now.getTime()
}
export const clearedLease = {
  executionToken: null,
  leaseExpiresAt: null,
  attemptDeadlineAt: null,
}
export const newestAnalysis = [
  { createdAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.AiAnalysisOrderByWithRelationInput[]

export const analysisStateSelect = {
  id: true,
  contractDocumentId: true,
  kind: true,
  status: true,
  createdAt: true,
  finishedAt: true,
  errorCode: true,
} satisfies Prisma.AiAnalysisSelect

export function analysisState(
  row: Prisma.AiAnalysisGetPayload<{ select: typeof analysisStateSelect }>,
) {
  return aiAnalysisStateSchema.parse({
    id: row.id,
    documentVersionId: row.contractDocumentId,
    kind: row.kind,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    errorCode: row.errorCode,
  })
}
