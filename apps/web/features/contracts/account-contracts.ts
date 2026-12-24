import {
  contractListQuerySchema,
  type ContractRecord,
  type ContractStatus,
  type ContractSummary,
} from '@pactly/contracts'
import type { ContractMetadata, Status } from '@/lib/demo-models'
import type { AccountRequest } from '@/features/auth/session-client'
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

function utcDate(now: Date, offset = 0) {
  const date = new Date(now)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function accountDaysRemaining(expiry: string | null, now = new Date()) {
  return expiry
    ? (Date.parse(expiry) - Date.parse(utcDate(now))) / 86_400_000
    : null
}

// Prefer the stored spelling for saved links and keep unknown tags removable.
export function accountTagSelection(
  selected: string[],
  available: string[] = [],
) {
  const names = new Map(available.map((tag) => [tag.toLowerCase(), tag]))
  const unique = new Map<string, string>()
  for (const tag of selected) {
    const key = tag.toLowerCase()
    if (!unique.has(key)) unique.set(key, names.get(key) ?? tag)
  }
  return [...unique.values()]
}

// Translates the library's URL filters into the API's list query.
export function contractListRequest(query: ContractQuery, now = new Date()) {
  const today = utcDate(now)
  const soon = utcDate(now, 30)
  const expiring = query.status === 'Expiring soon'
  const { from, to } = query
  return {
    search: query.search.trim(),
    status:
      query.status === 'All'
        ? undefined
        : query.status === 'Expiring soon'
          ? accountStatuses.Active
          : accountStatuses[query.status],
    tag: accountTagSelection(query.tags),
    expiryFrom: (expiring && from < today ? today : from) || undefined,
    expiryTo: (expiring && (!to || to > soon) ? soon : to) || undefined,
    sort: query.sort,
    direction: query.direction,
    page: query.page,
    pageSize: PAGE_SIZE,
  }
}

export function accountListFilters(query: ContractQuery, now = new Date()) {
  const request = contractListRequest(query, now)
  // Validate the user's range before intersecting it with the UTC window.
  const validation = contractListQuerySchema.safeParse({
    ...request,
    expiryFrom: query.from || undefined,
    expiryTo: query.to || undefined,
  })
  if (!validation.success) return { error: validation.error.issues[0].message }
  const empty = Boolean(
    request.expiryFrom &&
    request.expiryTo &&
    request.expiryFrom > request.expiryTo,
  )
  return { request, empty }
}

export function loadAccountContracts(
  request: AccountRequest,
  organizationId: string,
  filters: { request: ReturnType<typeof contractListRequest>; empty: boolean },
  withTags: boolean,
  isCurrent: () => boolean,
) {
  return request(async (api) => {
    // The filters can change while waiting for the lock or session validation.
    if (!isCurrent()) return
    const { request: query, empty } = filters
    return Promise.all([
      empty
        ? { contracts: [], total: 0, page: query.page, pageSize: PAGE_SIZE }
        : api.contracts(organizationId, query),
      withTags ? api.tags(organizationId) : null,
    ])
  })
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
    version: contract.version,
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
