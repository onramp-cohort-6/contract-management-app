'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import type { AccountRequest } from '@/features/auth/session-client'
import { ApiError, errorMessage } from '@/lib/api-client'
import {
  accountListFilters,
  contractRow,
  hasContractFilters,
} from '../account-contracts'
import { listOptions, tagOptions, type ContractScope } from '../account-queries'
import { useExpiryWindow } from '../use-expiry-window'
import { PAGE_SIZE, readContractQuery } from '../contract-query'
import {
  changeContractQuery,
  clearedFilters,
  contractHref,
} from '../contract-routes'
import type { ContractActions } from '../account-actions'
import { ContractLibrarySkeleton } from './contract-library-skeleton'
import { ContractLibraryView } from './contract-library-view'
import { LoadFailure } from './load-failure'

export function AccountContracts({
  scope,
  request,
  reconcile,
  actions,
}: {
  scope: ContractScope
  request: AccountRequest
  reconcile: () => Promise<void>
  actions: ContractActions
}) {
  const router = useRouter()
  const { organizationId } = scope
  const query = readContractQuery(useSearchParams())
  const [search, setSearch] = useState(query.search)
  const [initialLoading, setInitialLoading] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.search), 300)
    return () => window.clearTimeout(timer)
  }, [query.search])
  const now = useExpiryWindow(query.status === 'Expiring soon')
  const validation = accountListFilters(query, now)
  const options = listOptions(scope, request, query, now)
  const list = useQuery({
    ...options,
    enabled: options.enabled && search === query.search,
  })
  const tags = useQuery(tagOptions(scope, request))
  const error = list.error ?? tags.error
  const reconciled = useRef(false)
  useEffect(() => {
    if (!error) reconciled.current = false
    if (
      !reconciled.current &&
      error instanceof ApiError &&
      (error.status === 401 || error.status === 404)
    ) {
      reconciled.current = true
      void reconcile()
    }
  }, [error, reconcile])

  const current =
    search === query.search && !error && !validation.error && !list.isFetching
      ? list.data
      : undefined
  const lastPage = Math.max(1, Math.ceil((current?.total ?? 0) / PAGE_SIZE))
  useEffect(() => {
    if (current && query.page > lastPage)
      changeContractQuery({ page: lastPage }, true, organizationId)
  }, [current, query.page, lastPage, organizationId])
  const failure = error && (
    <LoadFailure
      message={errorMessage(error)}
      onRetry={() => {
        if (list.error) void list.refetch()
        if (tags.error) void tags.refetch()
      }}
    />
  )
  const loading = !current && !failure && !validation.error
  const showSkeleton =
    initialLoading && loading && !hasContractFilters(query) && query.page === 1
  useEffect(() => {
    if (!showSkeleton) setInitialLoading(false)
  }, [showSkeleton])
  if (showSkeleton) return <ContractLibrarySkeleton />

  return (
    <ContractLibraryView
      organizationId={organizationId}
      rows={current?.contracts.map(contractRow) ?? []}
      total={current?.total ?? 0}
      libraryEmpty={!current?.total && !hasContractFilters(query)}
      tags={error ? [] : (tags.data ?? [])}
      query={query}
      message={failure}
      filterError={
        validation.error
          ? { field: validation.field, message: validation.error }
          : undefined
      }
      unavailable={Boolean(failure || validation.error)}
      loading={loading}
      onChange={(patch, replace) =>
        changeContractQuery(patch, replace, organizationId)
      }
      onClear={() => changeContractQuery(clearedFilters, false, organizationId)}
      onOpen={(id) => router.push(contractHref({ id, query, organizationId }))}
      onAdd={actions.add}
      onEdit={actions.edit}
      onDelete={actions.remove}
    />
  )
}
