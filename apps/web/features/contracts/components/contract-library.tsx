'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { useWorkspace } from '@/features/workspace/workspace-provider'
import type { Contract } from '@/lib/demo-models'
import { readContractQuery } from '../contract-query'
import {
  changeContractQuery,
  clearedFilters,
  contractHref,
  currentContractQuery,
} from '../contract-routes'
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

  if (!ready) return <ContractLibrarySkeleton />

  function open(id: string) {
    router.push(contractHref({ id, query: currentContractQuery() }))
  }

  return (
    <>
      <ContractsPage
        contracts={organization.contracts}
        query={query}
        onChange={changeContractQuery}
        onClear={() => changeContractQuery(clearedFilters)}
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
