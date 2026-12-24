import {
  queryParams,
  readContractQuery,
  type ContractQuery,
} from './contract-query'

export function contractHref({
  id,
  query,
  template,
  organizationId,
}: {
  id?: string
  query?: ContractQuery
  template?: string
  organizationId?: string
} = {}) {
  const params = query ? queryParams(query) : new URLSearchParams()
  if (organizationId) params.set('organizationId', organizationId)
  if (id && template) params.set('template', template)
  const path = id ? `/contracts/${encodeURIComponent(id)}` : '/contracts'
  return params.size ? `${path}?${params}` : path
}

// Read the address bar directly because replaceState can run ahead of a render.
export function currentContractQuery() {
  return readContractQuery(new URLSearchParams(window.location.search))
}

export function changeContractQuery(
  patch: Partial<ContractQuery>,
  replace = false,
  organizationId?: string,
) {
  const url = contractHref({
    organizationId,
    query: { ...currentContractQuery(), ...patch, page: patch.page ?? 1 },
  })
  if (url === window.location.pathname + window.location.search) return
  if (replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
}

export const clearedFilters = {
  status: 'All',
  search: '',
  tags: [],
  from: '',
  to: '',
} satisfies Partial<ContractQuery>
