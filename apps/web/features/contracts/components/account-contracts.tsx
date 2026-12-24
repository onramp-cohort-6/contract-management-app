'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import type { z } from 'zod'
import type { contractListResponseSchema } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { ApiError, errorMessage } from '@/lib/api-client'
import {
  contractListRequest,
  contractRow,
  hasContractFilters,
} from '../account-contracts'
import { PAGE_SIZE, queryParams, readContractQuery } from '../contract-query'
import {
  changeContractQuery,
  clearedFilters,
  contractHref,
  currentContractQuery,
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
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const loadedSearch = useRef(query.search)
  const taggedBy = useRef<AccountRequest>(undefined)
  const reconciled = useRef(false)

  useEffect(() => {
    let current = true
    const wanted = readContractQuery(new URLSearchParams(filters))
    async function load() {
      loadedSearch.current = wanted.search
      try {
        // Filtering does not change the tag list, so load it once per refresh.
        const withTags = taggedBy.current !== request
        const [list, tagList] = await request((api) =>
          Promise.all([
            api.contracts(organizationId, contractListRequest(wanted)),
            withTags ? api.tags(organizationId) : null,
          ]),
        )
        if (!current) return
        reconciled.current = false
        if (tagList) {
          taggedBy.current = request
          setTags(tagList.tags)
        }
        setError('')
        const lastPage = Math.max(1, Math.ceil(list.total / PAGE_SIZE))
        if (list.page > lastPage) changeContractQuery({ page: lastPage }, true)
        else setResult({ ...list, filters })
      } catch (cause) {
        if (!current) return
        setError(errorMessage(cause))
        // A 404 can mean lost membership. Reconciling changes `request` and
        // loads again, so check only once per failure.
        const status = cause instanceof ApiError ? cause.status : undefined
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

  const failure = error && (
    <LoadFailure
      message={error}
      onRetry={() => {
        setError('')
        setAttempt((value) => value + 1)
      }}
    />
  )
  if (!result)
    return failure ? (
      <>
        <h1 className="mb-4">Contracts</h1>
        {failure}
      </>
    ) : (
      <ContractLibrarySkeleton />
    )

  const outdated = result.filters !== filters
  // Rows from other filters must not look like the answer to these ones.
  const unavailable = outdated && Boolean(error)
  return (
    <ContractLibraryView
      rows={unavailable ? [] : result.contracts.map(contractRow)}
      total={unavailable ? 0 : result.total}
      libraryEmpty={!result.total && !hasContractFilters(query)}
      tags={tags}
      query={query}
      message={failure}
      unavailable={unavailable}
      loading={outdated && !error}
      onChange={changeContractQuery}
      onClear={() => changeContractQuery(clearedFilters)}
      onOpen={(id) =>
        router.push(contractHref({ id, query: currentContractQuery() }))
      }
    />
  )
}
