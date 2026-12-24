'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import type { ContractRecord } from '@pactly/contracts'
import { Badge } from '@/components/badge'
import { pageHeadingClass } from '@/components/layout-classes'
import { buttonVariants } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatDate } from '@/lib/demo-data'
import { statusLabels } from '../account-contracts'
import { contractHref } from '../contract-routes'
import { AccountContractOverview } from './account-contract-overview'

export function AccountContractDetail({
  contract,
  backHref = contractHref(),
}: {
  contract: ContractRecord
  backHref?: string
}) {
  return (
    <>
      <Link className={buttonVariants({ variant: 'link' })} href={backHref}>
        <ArrowLeft size={14} aria-hidden="true" /> Back to contracts
      </Link>
      <div className={`${pageHeadingClass} mt-5 mb-5!`}>
        <div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 [&>h1]:basis-full [&>h1]:[overflow-wrap:anywhere]">
            <h1>{contract.title}</h1>
            <Badge value={statusLabels[contract.status]} />
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {contract.counterparty} <span className="mx-2">·</span> Last updated{' '}
            {formatDate(contract.updatedAt.slice(0, 10))}
          </p>
        </div>
      </div>
      <Tabs defaultValue="Overview">
        <TabsList aria-label="Contract sections">
          <TabsTrigger value="Overview">Overview</TabsTrigger>
        </TabsList>
        <TabsContent value="Overview">
          <AccountContractOverview contract={contract} />
        </TabsContent>
      </Tabs>
    </>
  )
}
