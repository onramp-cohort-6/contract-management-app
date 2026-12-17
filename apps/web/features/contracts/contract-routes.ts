import { queryParams, type ContractQuery } from './contract-query'

export function contractHref({
  id,
  query,
  template,
}: { id?: string; query?: ContractQuery; template?: string } = {}) {
  const params = query ? queryParams(query) : new URLSearchParams()
  if (id && template) params.set('template', template)
  const path = id ? `/contracts/${encodeURIComponent(id)}` : '/contracts'
  return params.size ? `${path}?${params}` : path
}
