import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/badge'
import { pageHeadingClass } from '@/components/layout-classes'
import { Button, buttonVariants } from '@/components/ui/button'
import { formatDate } from '@/lib/demo-data'
import type { Contract, Status } from '@/lib/demo-models'

export function ContractHeading({
  contract,
  backHref,
  onEdit,
  onStatus,
  children,
  trailing,
}: {
  contract: Pick<Contract, 'title' | 'counterparty' | 'status' | 'updated'> & {
    processing?: Contract['processing']
  }
  backHref: string
  onEdit?: () => void
  onStatus?: (status: Extract<Status, 'Active' | 'Terminated'>) => void
  children?: ReactNode
  trailing?: ReactNode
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
            <Badge value={contract.status} />
            {contract.processing && <Badge value={contract.processing} />}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {contract.counterparty} <span className="mx-2">·</span> Last updated{' '}
            {formatDate(contract.updated)}
          </p>
        </div>
        <div className="button-row flex max-w-full min-w-0 flex-wrap items-center gap-2">
          {children}
          {onEdit && (
            <Button variant="outline" onClick={onEdit}>
              Edit contract
            </Button>
          )}
          {onStatus && contract.status === 'Draft' && (
            <Button onClick={() => onStatus('Active')}>Activate</Button>
          )}
          {onStatus && contract.status === 'Active' && (
            <Button
              variant="destructive"
              onClick={() => onStatus('Terminated')}
            >
              Terminate
            </Button>
          )}
          {trailing}
        </div>
      </div>
    </>
  )
}
