import { daysUntil } from '@/lib/dates'
import { type Contract } from '@/lib/demo-models'

export const STATUSES = [
  'All',
  'Draft',
  'Active',
  'Expired',
  'Terminated',
  'Expiring soon',
] as const
export type ContractStatusFilter = (typeof STATUSES)[number]
const SORT_FIELDS = ['title', 'expiryDate', 'updated'] as const
export type SortField = (typeof SORT_FIELDS)[number]
export type ContractQuery = {
  status: ContractStatusFilter
  search: string
  tags: string[]
  from: string
  to: string
  sort: SortField
  direction: 'asc' | 'desc'
  page: number
}
export const PAGE_SIZE = 8
export function statusSlug(status: string) {
  return status.toLowerCase().replace(/ /g, '-')
}

export function upcomingExpiry(contract: Contract): number | null {
  const days = daysUntil(contract.expiry)
  return contract.status === 'Active' &&
    days !== null &&
    days >= 0 &&
    days <= 30
    ? days
    : null
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  )
}
export function readContractQuery(
  params: Pick<URLSearchParams, 'get' | 'getAll'>,
): ContractQuery {
  const from = params.get('expiryFrom') || '',
    to = params.get('expiryTo') || ''
  const page = Number(params.get('page') || '1')
  return {
    status:
      STATUSES.find((s) => statusSlug(s) === params.get('status')) || 'All',
    search: params.get('search') || '',
    tags: [...new Set(params.getAll('tag').filter(Boolean))],
    from: validDate(from) ? from : '',
    to: validDate(to) ? to : '',
    sort: SORT_FIELDS.find((s) => s === params.get('sort')) || 'updated',
    direction: params.get('direction') === 'asc' ? 'asc' : 'desc',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  }
}
export function queryParams(query: ContractQuery): URLSearchParams {
  const params = new URLSearchParams()
  if (query.status !== 'All') params.set('status', statusSlug(query.status))
  if (query.search) params.set('search', query.search)
  query.tags.forEach((tag) => params.append('tag', tag))
  if (query.from) params.set('expiryFrom', query.from)
  if (query.to) params.set('expiryTo', query.to)
  if (query.sort !== 'updated') params.set('sort', query.sort)
  if (query.direction !== 'desc') params.set('direction', query.direction)
  if (query.page > 1) params.set('page', String(query.page))
  return params
}
export function filterContracts(
  contracts: Contract[],
  query: ContractQuery,
): Contract[] {
  const search = query.search.trim().toLowerCase()
  return contracts
    .filter((c) => {
      if (!`${c.title} ${c.counterparty}`.toLowerCase().includes(search))
        return false
      if (query.status === 'Expiring soon') {
        if (upcomingExpiry(c) === null) return false
      } else if (query.status !== 'All' && c.status !== query.status)
        return false
      // ANY selected tag matches. The interface explicitly explains this behavior.
      if (query.tags.length && !query.tags.some((tag) => c.tags.includes(tag)))
        return false
      if ((query.from || query.to) && !c.expiry) return false
      if (query.from && c.expiry < query.from) return false
      if (query.to && c.expiry > query.to) return false
      return true
    })
    .sort((a, b) => {
      const key = query.sort === 'expiryDate' ? 'expiry' : query.sort
      if (key === 'expiry' && (!a.expiry || !b.expiry))
        return Number(!a.expiry) - Number(!b.expiry) || a.id.localeCompare(b.id)
      const result = a[key].localeCompare(b[key], undefined, {
        sensitivity: 'base',
      })
      return (
        result * (query.direction === 'asc' ? 1 : -1) ||
        a.id.localeCompare(b.id)
      )
    })
}
