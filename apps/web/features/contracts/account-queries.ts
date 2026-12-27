import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { ContractRecord } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { accountListFilters } from './account-contracts'
import type { ContractQuery } from './contract-query'

import type { WorkspaceScope } from '@/features/workspace/workspace-scope'

export type ContractScope = WorkspaceScope

export function contractKeys(scope: ContractScope) {
  const root = ['contracts', scope] as const
  const lists = [...root, 'list'] as const
  return {
    lists,
    list: (query: ContractQuery) => [...lists, query] as const,
    tags: [...root, 'tags'] as const,
    document: (id: string) => [...root, 'document', id] as const,
    detail: (id: string) => [...root, 'detail', id] as const,
  }
}

export function listOptions(
  scope: ContractScope,
  request: AccountRequest,
  query: ContractQuery,
  now = new Date(),
) {
  const filters = accountListFilters(query, now)
  const key = contractKeys(scope).list(query)
  return queryOptions({
    queryKey:
      query.status === 'Expiring soon'
        ? [...key, now.toISOString().slice(0, 10)]
        : key,
    enabled: Boolean(filters.request),
    queryFn: async ({ signal }) => {
      if (!filters.request) throw new Error(filters.error)
      const filtersForRequest = filters.request
      return request(async (api) => {
        // The filters can change while waiting for session validation.
        signal.throwIfAborted()
        if (filters.empty)
          return {
            contracts: [],
            total: 0,
            page: filtersForRequest.page,
            pageSize: filtersForRequest.pageSize,
          }
        const result = await api.contracts(
          scope.organizationId,
          filtersForRequest,
        )
        signal.throwIfAborted()
        return result
      })
    },
  })
}

export function documentOptions(
  scope: ContractScope,
  request: AccountRequest,
  id: string,
) {
  return queryOptions({
    queryKey: contractKeys(scope).document(id),
    queryFn: ({ signal }) =>
      request(async (api) => {
        signal.throwIfAborted()
        const result = await api.contractDocument(scope.organizationId, id)
        signal.throwIfAborted()
        return result
      }),
  })
}

export function detailOptions(
  scope: ContractScope,
  request: AccountRequest,
  id: string,
) {
  return queryOptions({
    queryKey: contractKeys(scope).detail(id),
    queryFn: ({ signal }) =>
      request(async (api) => {
        signal.throwIfAborted()
        const result = await api.contract(scope.organizationId, id)
        signal.throwIfAborted()
        return result.contract
      }),
  })
}

// A new dialog supersedes a library edit lookup, even when the manager
// stays mounted. Ignore both late results and late failures.
export async function loadContractForEdit(
  pending: Promise<ContractRecord>,
  isCurrent: () => boolean,
) {
  try {
    const record = await pending
    return isCurrent() ? record : undefined
  } catch (error) {
    if (isCurrent()) throw error
    return undefined
  }
}

export function tagOptions(scope: ContractScope, request: AccountRequest) {
  return queryOptions({
    queryKey: contractKeys(scope).tags,
    queryFn: ({ signal }) =>
      request(async (api) => {
        signal.throwIfAborted()
        const { tags } = await api.tags(scope.organizationId)
        signal.throwIfAborted()
        return tags
      }),
  })
}

export async function refreshContracts(
  client: QueryClient,
  scope: ContractScope,
  id: string,
  saved?: ContractRecord,
) {
  const keys = contractKeys(scope)
  const detail = keys.detail(id)
  const document = keys.document(id)
  if (saved) void client.invalidateQueries({ queryKey: document })
  else client.removeQueries({ queryKey: document })
  void client.cancelQueries({ queryKey: detail })
  if (saved) client.setQueryData(detail, saved)
  else client.removeQueries({ queryKey: detail })
  // Successful saves navigate to details. Refresh the library when it mounts
  // again rather than starting two more authenticated reads before navigation.
  const refetchType = saved ? 'none' : 'active'
  await Promise.all([
    client.invalidateQueries({ queryKey: keys.lists, refetchType }),
    client.invalidateQueries({ queryKey: keys.tags, refetchType }),
  ])
}
