import type {
  ContractRecord,
  ContractStatus,
  ContractSummary,
} from '@pactly/contracts'
import { dateFromNow } from '@/lib/demo-data'
import type { ContractMetadata, Status } from '@/lib/demo-models'
import { PAGE_SIZE, type ContractQuery } from './contract-query'

export const statusLabels = {
  draft: 'Draft',
  active: 'Active',
  expired: 'Expired',
  terminated: 'Terminated',
} as const satisfies Record<ContractStatus, Status>

export const accountStatuses = {
  Draft: 'draft',
  Active: 'active',
  Expired: 'expired',
  Terminated: 'terminated',
} as const satisfies Record<Status, ContractStatus>

// Translates the library's URL filters into the API's list query.
export function contractListRequest(
  query: ContractQuery,
  today = dateFromNow(0),
  soon = dateFromNow(30),
) {
  const expiring = query.status === 'Expiring soon'
  const { from, to } = query
  return {
    search: query.search.trim().slice(0, 250),
    status:
      query.status === 'All'
        ? undefined
        : query.status === 'Expiring soon'
          ? accountStatuses.Active
          : accountStatuses[query.status],
    tag: query.tags
      .filter((tag) => tag.trim() && tag.trim().length <= 80)
      .slice(0, 20),
    expiryFrom: (expiring && from < today ? today : from) || undefined,
    expiryTo: (expiring && (!to || to > soon) ? soon : to) || undefined,
    sort: query.sort,
    direction: query.direction,
    page: Math.min(query.page, 1_000_000),
    pageSize: PAGE_SIZE,
  }
}

export function hasContractFilters(query: ContractQuery) {
  return Boolean(
    query.search.trim() ||
    query.status !== 'All' ||
    query.tags.length ||
    query.from ||
    query.to,
  )
}

export function contractRow(contract: ContractSummary) {
  return {
    id: contract.id,
    title: contract.title,
    counterparty: contract.counterparty,
    status: statusLabels[contract.status],
    expiry: contract.expiryDate ?? '',
    tags: contract.tags,
    updated: contract.updatedAt.slice(0, 10),
  }
}

// Group digits as text because large amounts lose precision as numbers.
function formatAmount(value: string | null) {
  const [whole, fraction] = (value ?? '').split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',')
  return fraction ? `${grouped}.${fraction.padEnd(2, '0')}` : grouped
}

export function contractDetails(contract: ContractRecord): ContractMetadata {
  return {
    title: contract.title,
    counterparty: contract.counterparty,
    status: statusLabels[contract.status],
    effective: contract.effectiveDate ?? '',
    expiry: contract.expiryDate ?? '',
    value: formatAmount(contract.value),
    currency: contract.currency ?? '',
    payment: contract.paymentTerms ?? '',
    renewal: contract.renewalTerms ?? '',
    tags: contract.tags,
    notes: contract.notes ?? '',
  }
}
