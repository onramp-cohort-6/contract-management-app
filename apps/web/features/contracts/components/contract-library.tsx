'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { useWorkspace } from '@/features/workspace/workspace-provider'
import type { Contract } from '@/lib/demo-models'
import { readContractQuery, type ContractQuery } from '../contract-query'
import { contractHref } from '../contract-routes'
import { useContractActions } from '../use-contract-actions'
import { ContractForm } from './contract-form'
import { ContractsPage } from './contracts-page'
import { ContractLibrarySkeleton } from './contract-library-skeleton'

export function ContractLibrary() {
  const { ready, organization, canEdit, owner } = useWorkspace()
  const router = useRouter()
  const query = readContractQuery(useSearchParams())
  const actions = useContractActions()
  const [dialog, setDialog] = useState<
    | { type: 'edit'; contract?: Contract }
    | { type: 'delete'; contract: Contract }
    | null
  >(null)

  function changeQuery(patch: Partial<ContractQuery>, replace = false) {
    const current = readContractQuery(
      new URLSearchParams(window.location.search),
    )
    const url = contractHref({
      query: { ...current, ...patch, page: patch.page ?? 1 },
    })
    if (url === window.location.pathname + window.location.search) return
    if (replace) window.history.replaceState(null, '', url)
    else window.history.pushState(null, '', url)
  }

  if (!ready) return <ContractLibrarySkeleton />

  function open(id: string) {
    const current = readContractQuery(
      new URLSearchParams(window.location.search),
    )
    router.push(contractHref({ id, query: current }))
  }

  return (
    <>
      <ContractsPage
        contracts={organization.contracts}
        query={query}
        onChange={changeQuery}
        onClear={() =>
          changeQuery({ status: 'All', search: '', tags: [], from: '', to: '' })
        }
        onAdd={() => {
          if (canEdit) setDialog({ type: 'edit' })
        }}
        onEdit={(contract) => {
          if (canEdit) setDialog({ type: 'edit', contract })
        }}
        onOpen={open}
        onDownload={actions.download}
        onDelete={(contract) => {
          if (owner) setDialog({ type: 'delete', contract })
        }}
        canEdit={canEdit}
        owner={owner}
      />
      {dialog?.type === 'edit' && canEdit && (
        <ContractForm
          initial={dialog.contract}
          onClose={() => setDialog(null)}
          onSave={(contract) => {
            actions.save(contract)
            setDialog(null)
            open(contract.id)
          }}
        />
      )}
      {dialog?.type === 'delete' && owner && (
        <ConfirmationDialog
          title="Delete contract?"
          description="This action removes the contract from this demo workspace."
          confirmLabel="Delete contract"
          destructive
          onClose={() => setDialog(null)}
          onConfirm={() => {
            actions.remove(dialog.contract)
            setDialog(null)
          }}
        >
          Are you sure? This action cannot be undone during this session.
        </ConfirmationDialog>
      )}
    </>
  )
}
