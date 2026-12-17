'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ContractForm } from '@/features/contracts/components/contract-form'
import {
  readContractQuery,
  statusSlug,
} from '@/features/contracts/contract-query'
import { contractHref } from '@/features/contracts/contract-routes'
import { useContractActions } from '@/features/contracts/use-contract-actions'
import { useWorkspace } from '@/features/workspace/workspace-provider'
import { Dashboard } from './dashboard'
import { DashboardSkeleton } from './dashboard-skeleton'

export function DashboardView() {
  const router = useRouter()
  const { ready, organization, session, canEdit } = useWorkspace()
  const actions = useContractActions()
  const [adding, setAdding] = useState(false)
  const open = (id: string) => router.push(contractHref({ id }))

  if (!ready) return <DashboardSkeleton />

  return (
    <>
      <Dashboard
        userName={session.profileName}
        contracts={organization.contracts}
        canEdit={canEdit}
        onAdd={() => setAdding(true)}
        onOpen={open}
        onFilter={(status) =>
          router.push(
            contractHref({
              query: readContractQuery(
                new URLSearchParams({ status: statusSlug(status) }),
              ),
            }),
          )
        }
      />
      {adding && canEdit && (
        <ContractForm
          onClose={() => setAdding(false)}
          onSave={(contract) => {
            actions.save(contract)
            setAdding(false)
            open(contract.id)
          }}
        />
      )}
    </>
  )
}
