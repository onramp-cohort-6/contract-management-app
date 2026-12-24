'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { FileText } from 'lucide-react'
import { contractParamsSchema, type ContractRecord } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { WorkspaceEmptyState } from '@/features/workspace/components/workspace-empty-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ApiError, errorMessage } from '@/lib/api-client'
import { contractHref } from '../contract-routes'
import { AccountContractDetail } from './account-contract-detail'
import { ContractDetailSkeleton } from './contract-detail-skeleton'

export function AccountContractView({
  organizationId,
  contractId,
  request,
  reconcile,
}: {
  organizationId: string
  contractId: string
  request: AccountRequest
  reconcile: () => Promise<void>
}) {
  const valid = contractParamsSchema.safeParse({
    organizationId,
    contractId,
  }).success
  const [contract, setContract] = useState<ContractRecord>()
  const [missing, setMissing] = useState(!valid)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const reconciled = useRef(false)

  const refresh = useCallback(async () => {
    if (!valid) return
    const version = ++generation.current
    try {
      const result = await request((api) =>
        api.contract(organizationId, contractId),
      )
      if (generation.current !== version) return
      setContract(result.contract)
      setMissing(false)
      setError('')
      reconciled.current = false
    } catch (cause) {
      if (generation.current !== version) return
      const status = cause instanceof ApiError ? cause.status : undefined
      if (status === 404) {
        setContract(undefined)
        setMissing(true)
        setError('')
      } else setError(errorMessage(cause))
      // A 404 can mean lost membership. Reconciling changes `request` and runs
      // this again, so check only once per failure.
      if ((status === 401 || status === 404) && !reconciled.current) {
        reconciled.current = true
        await reconcile()
      }
    }
  }, [organizationId, contractId, valid, request, reconcile])

  useEffect(() => {
    void refresh()
    return () => {
      generation.current++
    }
  }, [refresh])

  if (missing)
    return (
      <Card>
        <WorkspaceEmptyState
          icon={<FileText aria-hidden="true" />}
          title="Contract not found in this workspace"
          description="It may have been deleted, or it may belong to another workspace."
          action={
            <Link className={buttonVariants()} href={contractHref()}>
              Back to contracts
            </Link>
          }
          className="py-12"
        />
      </Card>
    )
  const failure = error && (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
      <p role="alert">{error}</p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setError('')
          void refresh()
        }}
      >
        Retry
      </Button>
    </div>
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
      <AccountContractDetail contract={contract} />
    </>
  )
}
