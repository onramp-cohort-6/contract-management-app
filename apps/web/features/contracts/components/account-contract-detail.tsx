'use client'

import { ContractHeading } from './contract-heading'
import type { ContractRecord } from '@pactly/contracts'
import { Button } from '@/components/ui/button'
import { ContractHistory } from './contract-history'
import type { ContractActions } from './account-contract-manager'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { accountStatuses, statusLabels } from '../account-contracts'
import { contractHref } from '../contract-routes'
import { AccountContractOverview } from './account-contract-overview'

export function AccountContractDetail({
  contract,
  backHref = contractHref(),
  actions,
}: {
  contract: ContractRecord
  backHref?: string
  actions?: ContractActions
}) {
  return (
    <>
      <ContractHeading
        contract={{
          ...contract,
          status: statusLabels[contract.status],
          updated: contract.updatedAt.slice(0, 10),
        }}
        backHref={backHref}
        onEdit={actions?.edit ? () => actions.edit?.(contract) : undefined}
        onStatus={
          actions?.status
            ? (status) => actions.status?.(contract, accountStatuses[status])
            : undefined
        }
        trailing={
          actions?.remove && (
            <Button
              variant="outline"
              onClick={() => actions.remove?.(contract)}
            >
              Delete contract
            </Button>
          )
        }
      />
      <Tabs defaultValue="Overview">
        <TabsList aria-label="Contract sections">
          <TabsTrigger value="Overview">Overview</TabsTrigger>
          <TabsTrigger value="History">History</TabsTrigger>
        </TabsList>
        <TabsContent value="Overview">
          <AccountContractOverview contract={contract} />
        </TabsContent>
        <TabsContent value="History">
          <ContractHistory
            contract={{
              history: contract.history.map((event) => ({
                from: event.previousStatus
                  ? statusLabels[event.previousStatus]
                  : 'Created',
                to: statusLabels[event.newStatus],
                by: event.changedBy?.name ?? 'System',
                date: event.changedAt.slice(0, 10),
              })),
            }}
          />
        </TabsContent>
      </Tabs>
    </>
  )
}
