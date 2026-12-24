import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { ContractRecord } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { accountListFilters, loadAccountContracts } from './account-contracts'
import type { ContractQuery } from './contract-query'

export type ContractScope = {
  userId: string
  revision: string
  organizationId: string
}

export function contractKeys(scope: ContractScope) {
  const root = ['contracts', scope] as const
  const lists = [...root, 'list'] as const
  return {
    lists,
    list: (query: ContractQuery) => [...lists, query] as const,
    tags: [...root, 'tags'] as const,
    detail: (id: string) => [...root, 'detail', id] as const,
  }
}

export function listOptions(
  scope: ContractScope,
  request: AccountRequest,
  query: ContractQuery,
) {
  const filters = accountListFilters(query)
  return queryOptions({
    queryKey: contractKeys(scope).list(query),
    enabled: Boolean(filters.request),
    queryFn: async ({ signal }) => {
      if (!filters.request) throw new Error(filters.error)
      const result = await loadAccountContracts(
        request,
        scope.organizationId,
        {
          request: filters.request,
          empty: filters.empty,
        },
        false,
        () => !signal.aborted,
      )
      signal.throwIfAborted()
      if (!result) throw new Error('Contract request was superseded')
      return result[0]
    },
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
