'use client'
import { emptyClass } from '@/components/layout-classes'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { FileText } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { useWorkspace } from '@/features/workspace/workspace-provider'
import type { Contract, Status } from '@/lib/demo-models'
import { readContractQuery } from '../contract-query'
import { contractHref } from '../contract-routes'
import { activeWorkspaceContract } from '../contract-save'
import { useContractActions } from '../use-contract-actions'
import { ContractDetail } from './contract-detail'
import { ContractDetailSkeleton } from './contract-detail-skeleton'
import { ContractForm } from './contract-form'

export function ContractView({ id }: { id: string }) {
  const { ready, organization, session, canEdit } = useWorkspace()
  const params = useSearchParams()
  const template = organization.templates.find(
    ({ id }) => id === params.get('template'),
  )?.id
  const actions = useContractActions()
  const [dialog, setDialog] = useState<
    | { type: 'edit' }
    | { type: 'status'; status: Status; original: Contract }
    | null
  >(null)
  const backHref = contractHref({ query: readContractQuery(params) })

  if (!ready) return <ContractDetailSkeleton />
  const contract = activeWorkspaceContract(session, id)
  if (!contract)
    return (
      <Card>
        <div className={`${emptyClass}`}>
          <FileText size={24} />
          <h1 className="text-sm font-semibold">
            Contract not found in this workspace
          </h1>
          <p>
            Choose the correct workspace or return to your contract library.
          </p>
          <Link className={buttonVariants()} href={backHref}>
            Back to contracts
          </Link>
        </div>
      </Card>
    )

  return (
    <>
      <ContractDetail
        key={JSON.stringify([
          contract.id,
          contract.documentVersion,
          contract.documentKey,
          template,
        ])}
        contract={contract}
        templates={organization.templates}
        initialTemplate={template}
        canEdit={canEdit}
        backHref={backHref}
        onEdit={() => {
          if (canEdit) setDialog({ type: 'edit' })
        }}
        onUpdate={(patch) => actions.patch(contract, patch)}
        onProcess={() => actions.process(contract)}
        onStatus={(status) => {
          if (canEdit) setDialog({ type: 'status', status, original: contract })
        }}
        onDownload={() => actions.download(contract)}
      />
      {dialog?.type === 'edit' && canEdit && (
        <ContractForm
          initial={contract}
          onClose={() => setDialog(null)}
          onSave={(next) => {
            actions.save(next)
            setDialog(null)
          }}
        />
      )}
      {dialog?.type === 'status' && canEdit && (
        <ConfirmationDialog
          title={`${dialog.status} contract?`}
          description="This change will be recorded in the contract history."
          confirmLabel="Confirm change"
          onClose={() => setDialog(null)}
          onConfirm={() => {
            actions.setStatus(dialog.original, dialog.status)
            setDialog(null)
          }}
        >
          Are you sure you want to change this contract from{' '}
          {dialog.original.status} to {dialog.status}?
        </ConfirmationDialog>
      )}
    </>
  )
}
