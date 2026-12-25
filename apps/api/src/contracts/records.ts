import type { Prisma } from '@pactly/database'
import {
  contractResponseSchema,
  type ContractSummary,
  type ContractRecord,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
export const summarySelect = {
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
export function visibleContracts(tenantId: string) {
  return { tenantId, deletedAt: null } satisfies Prisma.ContractWhereInput
}

export function fromDate(date: Date | null) {
  return date && date.toISOString().slice(0, 10)
}

export function toDate(date: string | null | undefined) {
  return date ? new Date(`${date}T00:00:00.000Z`) : date
}

export function summaryResponse(row: SummaryRow): ContractSummary {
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

export function detailResponse(row: DetailRow): ContractRecord {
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

export async function readContract(
  db: Pick<Prisma.TransactionClient, 'contract'>,
  tenantId: string,
  contractId: string,
): Promise<DetailRow> {
  const row = await db.contract.findFirst({
    where: { ...visibleContracts(tenantId), id: contractId },
    select: detailSelect,
  })
  if (!row) throw new HttpError(404, 'Contract not found')
  return row
}
