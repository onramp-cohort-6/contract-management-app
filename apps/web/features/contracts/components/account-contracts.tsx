'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import type { z } from 'zod'
import type { contractListResponseSchema } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { ApiError, errorMessage } from '@/lib/api-client'
import {
  accountListFilters,
  contractRow,
  hasContractFilters,
} from '../account-contracts'
import { PAGE_SIZE, queryParams, readContractQuery } from '../contract-query'
import {
  changeContractQuery,
  clearedFilters,
  contractHref,
} from '../contract-routes'
import { ContractLibrarySkeleton } from './contract-library-skeleton'
import { ContractLibraryView } from './contract-library-view'
import { LoadFailure } from './load-failure'

const SEARCH_DELAY = 300

export function AccountContracts({
  organizationId,
  request,
  reconcile,
}: {
  organizationId: string
  request: AccountRequest
  reconcile: () => Promise<void>
}) {
  const router = useRouter()
  const query = readContractQuery(useSearchParams())
  // Identifies the filters on screen, so results can be matched to them.
  const filters = queryParams(query).toString()
  const [result, setResult] = useState<
    z.infer<typeof contractListResponseSchema> & { filters: string }
  >()
  const [tags, setTags] = useState<string[]>([])
  const [error, setError] = useState<{ filters: string; message: string }>()
  const [attempt, setAttempt] = useState(0)
  const loadedSearch = useRef(query.search)
  const taggedBy = useRef<AccountRequest>(undefined)
  const reconciled = useRef(false)
  const validation = accountListFilters(query)

  useEffect(() => {
    let current = true
    const wanted = readContractQuery(new URLSearchParams(filters))
    const parsed = accountListFilters(wanted)
    if (!parsed.request) return
    const { request: listQuery, empty } = parsed
    async function load() {
      loadedSearch.current = wanted.search
      try {
        // Filtering does not change the tag list, so load it once per refresh.
        const withTags = taggedBy.current !== request
        const [list, tagList] = await request((api) =>
          Promise.all([
            empty
              ? {
                  contracts: [],
                  total: 0,
                  page: listQuery.page,
                  pageSize: PAGE_SIZE,
                }
              : api.contracts(organizationId, listQuery),
            withTags ? api.tags(organizationId) : null,
          ]),
        )
        if (!current) return
        reconciled.current = false
        if (tagList) {
          taggedBy.current = request
          setTags(tagList.tags)
        }
        setError(undefined)
        const lastPage = Math.max(1, Math.ceil(list.total / PAGE_SIZE))
        if (list.page > lastPage)
          changeContractQuery({ page: lastPage }, true, organizationId)
        else setResult({ ...list, filters })
      } catch (cause) {
        if (!current) return
        setError({ filters, message: errorMessage(cause) })
        // A 404 can mean lost membership. Reconciling changes `request` and
        // loads again, so check only once per failure.
        const status = cause instanceof ApiError ? cause.status : undefined
        if (status === 401 || status === 404) setResult(undefined)
        if ((status === 401 || status === 404) && !reconciled.current) {
          reconciled.current = true
          await reconcile()
        }
      }
    }
    const timer = window.setTimeout(
      () => void load(),
      wanted.search === loadedSearch.current ? 0 : SEARCH_DELAY,
    )
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [organizationId, filters, request, reconcile, attempt])

  const failure = validation.error ? (
    <p role="alert" className="mb-4 text-sm text-destructive">
      {validation.error}
    </p>
  ) : (
    error?.filters === filters && (
      <LoadFailure
        message={error.message}
        onRetry={() => {
          setError(undefined)
          setAttempt((value) => value + 1)
        }}
      />
    )
  )
  if (!result && !failure && !hasContractFilters(query) && query.page === 1)
    return <ContractLibrarySkeleton />

  const current = result?.filters === filters ? result : undefined
  return (
    <ContractLibraryView
      organizationId={organizationId}
      rows={current?.contracts.map(contractRow) ?? []}
      total={current?.total ?? 0}
      libraryEmpty={!current?.total && !hasContractFilters(query)}
      tags={tags}
      query={query}
      message={failure}
      unavailable={Boolean(failure)}
      loading={!current && !failure}
      onChange={(patch, replace) =>
        changeContractQuery(patch, replace, organizationId)
      }
      onClear={() => changeContractQuery(clearedFilters, false, organizationId)}
      onOpen={(id) => router.push(contractHref({ id, query, organizationId }))}
    />
  )
}
