'use client'

import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { FileText } from 'lucide-react'
import { contractParamsSchema } from '@pactly/contracts'
import { detailOptions, type ContractScope } from '../account-queries'
import type { ContractActions } from '../account-actions'
import type { AccountRequest } from '@/features/auth/session-client'
import { WorkspaceEmptyState } from '@/features/workspace/components/workspace-empty-state'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ApiError, errorMessage } from '@/lib/api-client'
import { readContractQuery } from '../contract-query'
import { contractHref } from '../contract-routes'
import { AccountDocument } from './account-document'
import { AccountContractDetail } from './account-contract-detail'
import { ContractDetailSkeleton } from './contract-detail-skeleton'
import { LoadFailure } from './load-failure'

export function AccountContractView({
  scope,
  actions,
  contractId,
  request,
  reconcile,
}: {
  scope: ContractScope
  actions: ContractActions
  contractId: string
  request: AccountRequest
  reconcile: () => Promise<void>
}) {
  // Return to the same filters and page of the list.
  const { organizationId } = scope
  const backHref = contractHref({
    organizationId,
    query: readContractQuery(useSearchParams()),
  })
  const valid = contractParamsSchema.safeParse({
    organizationId,
    contractId,
  }).success
  const detail = useQuery({
    ...detailOptions(scope, request, contractId),
    enabled: valid,
  })
  const status =
    detail.error instanceof ApiError ? detail.error.status : undefined
  const missing = !valid || status === 404
  const contract = detail.error || detail.isFetching ? undefined : detail.data
  const reconciled = useRef(false)
  useEffect(() => {
    if (!detail.error) reconciled.current = false
    if ((status === 401 || status === 404) && !reconciled.current) {
      reconciled.current = true
      void reconcile()
    }
  }, [detail.error, status, reconcile])

  if (missing)
    return (
      <Card>
        <WorkspaceEmptyState
          icon={<FileText aria-hidden="true" />}
          title="Contract not found in this workspace"
          description="It may have been deleted, or it may belong to another workspace."
          action={
            <Link className={buttonVariants()} href={backHref}>
              Back to contracts
            </Link>
          }
          className="py-12"
        />
      </Card>
    )
  const failure = detail.error && (
    <LoadFailure
      message={errorMessage(detail.error)}
      onRetry={() => void detail.refetch()}
    />
  )
  if (!contract)
    return failure ? (
      <>
        <h1 className="mb-4">Contract</h1>
        {failure}
      </>
    ) : (
      <ContractDetailSkeleton />
    )
  return (
    <>
      {failure}
      <AccountContractDetail
        contract={contract}
        backHref={backHref}
        actions={actions}
        document={
          <AccountDocument
            contract={contract}
            scope={scope}
            request={request}
            reconcile={reconcile}
            edit={actions.editDocument}
            reload={() => void detail.refetch()}
          />
        }
      />
    </>
  )
}
