'use client'
import Link from 'next/link'
import { pageHeadingClass } from '@/components/layout-classes'
import { Card, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  FileText,
  Plus,
} from 'lucide-react'
import { type Contract, type Status, formatDate } from '@/lib/demo-data'
import {
  dashboardClass,
  metricsClass,
  sectionsClass,
} from './dashboard-classes'
import {
  upcomingExpiry,
  type ContractStatusFilter,
} from '@/features/contracts/contract-query'
import { contractHref } from '@/features/contracts/contract-routes'

type DashboardProps = {
  contracts: Contract[]
  onFilter: (status: ContractStatusFilter) => void
  onAdd: () => void
  canEdit: boolean
  userName?: string | null
}

const STATUS_COLORS: { label: Status; color: string }[] = [
  { label: 'Active', color: '#2c9670' },
  { label: 'Draft', color: '#a0acbf' },
  { label: 'Expired', color: '#d9a04d' },
  { label: 'Terminated', color: '#ce7480' },
]

function remainingLabel(days: number) {
  if (days === 0) return 'Due today'
  return `${days} ${days === 1 ? 'day' : 'days'} left`
}

export function Dashboard({
  contracts,
  onFilter,
  onAdd,
  canEdit,
  userName,
}: DashboardProps) {
  const distribution = STATUS_COLORS.map(({ label, color }) => ({
    label,
    color,
    count: contracts.filter((contract) => contract.status === label).length,
  }))

  const upcoming = contracts
    .flatMap((contract) => {
      const days = upcomingExpiry(contract)
      return days === null ? [] : [{ contract, days }]
    })
    .sort(
      (a, b) =>
        a.days - b.days || a.contract.expiry.localeCompare(b.contract.expiry),
    )

  const total = contracts.length
  const firstName = userName?.trim().split(/\s+/)[0] || 'there'
  let offset = 0
  const segments = distribution.flatMap(({ count, color }) => {
    if (!count || !total) return []
    const start = offset
    offset += (count / total) * 100
    return [`${color} ${start}% ${offset}%`]
  })

  const stats = [
    {
      label: 'Total contracts',
      value: total,
      foot: 'All agreements in your workspace',
      icon: FileText,
      filter: 'All',
      tone: 'primary',
    },
    {
      label: 'Active contracts',
      value: distribution[0].count,
      foot: 'Currently in effect',
      icon: CheckCircle2,
      filter: 'Active',
      tone: 'green',
    },
    {
      label: 'Expiring soon',
      value: upcoming.length,
      foot: 'Within the next 30 days',
      icon: CalendarClock,
      filter: 'Expiring soon',
      tone: 'amber',
    },
    {
      label: 'Expired contracts',
      value: distribution[2].count,
      foot: 'Past their expiry date',
      icon: CircleAlert,
      filter: 'Expired',
      tone: 'slate',
    },
  ] satisfies {
    label: string
    value: number
    foot: string
    icon: typeof FileText
    filter: ContractStatusFilter
    tone: string
  }[]

  return (
    <div className={dashboardClass}>
      <div
        className={`${pageHeadingClass} @max-[480px]/pactly-dashboard:mb-[18px]`}
      >
        <div>
          <h1>Welcome back, {firstName}</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            Here&apos;s what&apos;s happening with your contracts today.
          </p>
        </div>
        {canEdit && (
          <Button
            type="button"
            variant="default"
            size="default"
            onClick={onAdd}
          >
            <Plus size={16} aria-hidden="true" /> Add contract
          </Button>
        )}
      </div>

      <section className={metricsClass} aria-label="Contract statistics">
        {stats.map(({ label, value, foot, icon: Icon, filter, tone }) => (
          <button
            type="button"
            key={label}
            className="grid min-w-0 grid-rows-[auto_auto_1fr] content-start rounded-[12px] border border-border bg-card px-5 py-[18px] text-left text-foreground shadow-(--shadow-panel) transition-[border-color,background-color,box-shadow] duration-[160ms] hover:border-[#bfc7e1] hover:bg-[#fcfcff] hover:shadow-[0_3px_12px_#1824380c] @max-[480px]/pactly-dashboard:p-[13px]"
            onClick={() => onFilter(filter)}
            aria-label={`${label}: ${value}. View contracts`}
          >
            <span className="flex min-h-[38px] items-center justify-between gap-2.5 @max-[480px]/pactly-dashboard:items-start @max-[480px]/pactly-dashboard:gap-1.5">
              <span className="min-w-0 text-[13px]/[1.4] font-semibold text-(--text-secondary) [overflow-wrap:anywhere] @max-[480px]/pactly-dashboard:text-xs">
                {label}
              </span>
              <span
                className="grid size-[34px] flex-none place-items-center rounded-[9px] bg-accent text-primary data-[tone=green]:bg-[#e8f5ee] data-[tone=green]:text-[#217655] data-[tone=amber]:bg-[#fff2df] data-[tone=amber]:text-[#946017] data-[tone=slate]:bg-[#edf0f5] data-[tone=slate]:text-[#58677c] @max-[480px]/pactly-dashboard:size-[27px] @max-[480px]/pactly-dashboard:rounded-[7px] @max-[480px]/pactly-dashboard:[&_svg]:size-[15px]"
                data-tone={tone}
              >
                <Icon size={17} aria-hidden="true" />
              </span>
            </span>
            <span className="mt-2.5 block text-[30px]/[1.15] font-bold tracking-[-0.045em] tabular-nums [overflow-wrap:anywhere] @max-[480px]/pactly-dashboard:text-[26px]">
              {value}
            </span>
            <span className="mt-1.5 block text-xs/[1.5] text-muted-foreground [overflow-wrap:anywhere] @max-[480px]/pactly-dashboard:text-[11px]">
              {foot}
            </span>
          </button>
        ))}
      </section>

      <div className={sectionsClass}>
        <Card className="min-w-0" aria-labelledby="dashboard-expirations">
          <div className="flex items-start justify-between gap-3 px-(--space-panel) pt-5 pb-[17px] [&>div]:min-w-0 [&>button]:flex-none @max-[480px]/pactly-dashboard:gap-2 @max-[480px]/pactly-dashboard:px-3.5 @max-[480px]/pactly-dashboard:pt-4 @max-[480px]/pactly-dashboard:pb-3.5 @max-[285px]/pactly-dashboard:flex-wrap">
            <div>
              <CardTitle id="dashboard-expirations">
                Upcoming expirations
              </CardTitle>
              <CardDescription>
                Active contracts expiring within 30 days.
              </CardDescription>
            </div>
            <button
              type="button"
              className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border-0 bg-transparent px-[5px] py-1 text-xs font-semibold whitespace-nowrap text-primary transition-colors duration-[160ms] hover:bg-accent hover:text-[#383f9e]"
              onClick={() => onFilter('Expiring soon')}
            >
              View all <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          {upcoming.length > 0 ? (
            <ul className="m-0 list-none p-0 [&>li]:min-w-0 [&>li]:border-t [&>li]:border-border [&>li:last-child>a]:rounded-b-[11px]">
              {upcoming.slice(0, 4).map(({ contract, days }) => (
                <li key={contract.id}>
                  <Link
                    href={contractHref({ id: contract.id })}
                    className="group grid w-full min-w-0 grid-cols-[36px_minmax(0,1fr)_auto_16px] items-center gap-3 border-0 bg-transparent px-(--space-panel) py-[15px] text-left transition-colors duration-[160ms] hover:bg-(--surface-subtle) focus-visible:outline-offset-[-3px] @max-[480px]/pactly-dashboard:grid-cols-[32px_minmax(0,1fr)_16px] @max-[480px]/pactly-dashboard:gap-x-2.5 @max-[480px]/pactly-dashboard:gap-y-1.5 @max-[480px]/pactly-dashboard:px-3.5 @max-[480px]/pactly-dashboard:py-[13px]"
                  >
                    <span className="grid h-10 w-9 place-items-center rounded-[9px] bg-accent text-primary @max-[480px]/pactly-dashboard:row-span-2 @max-[480px]/pactly-dashboard:row-start-1 @max-[480px]/pactly-dashboard:h-9 @max-[480px]/pactly-dashboard:w-8 @max-[480px]/pactly-dashboard:self-start">
                      <FileText size={17} aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-col gap-1 [&_strong]:text-[13px]/[1.4] [&_strong]:font-[650] [&_strong]:text-foreground [&_strong]:[overflow-wrap:anywhere] [&>span]:text-xs/[1.45] [&>span]:text-muted-foreground [&>span]:[overflow-wrap:anywhere]">
                      <strong>{contract.title}</strong>
                      <span>
                        {contract.counterparty || 'No counterparty specified'}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1 text-xs/[1.55] whitespace-nowrap text-(--text-secondary) tabular-nums @max-[480px]/pactly-dashboard:col-start-2 @max-[480px]/pactly-dashboard:row-start-2 @max-[480px]/pactly-dashboard:flex-row @max-[480px]/pactly-dashboard:flex-wrap @max-[480px]/pactly-dashboard:items-center @max-[480px]/pactly-dashboard:justify-start @max-[480px]/pactly-dashboard:gap-x-2 @max-[480px]/pactly-dashboard:gap-y-[5px] @max-[480px]/pactly-dashboard:whitespace-normal">
                      <time dateTime={contract.expiry}>
                        {formatDate(contract.expiry)}
                      </time>
                      <span
                        className="text-[11px] font-semibold text-[#8c5719] data-[urgent=true]:text-[#a23b48]"
                        data-urgent={days <= 7}
                      >
                        {remainingLabel(days)}
                      </span>
                    </span>
                    <ChevronRight
                      size={16}
                      className="text-[#8290a3] transition-colors duration-[160ms] group-hover:text-primary @max-[480px]/pactly-dashboard:col-start-3 @max-[480px]/pactly-dashboard:row-span-2 @max-[480px]/pactly-dashboard:row-start-1"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-[9px] px-5 pt-[26px] pb-[30px] text-center [&_strong]:text-sm [&_strong]:font-[650] [&_strong]:text-foreground [&_p]:max-w-[290px] [&_p]:text-xs/[1.55] [&_p]:text-muted-foreground [&>button]:mt-1">
              <span className="grid size-11 place-items-center rounded-[11px] bg-accent text-primary">
                <CalendarClock size={23} aria-hidden="true" />
              </span>
              <strong>No upcoming expirations</strong>
              <p>
                Active contracts expiring in the next 30 days will appear here.
              </p>
              {total === 0 && canEdit && (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={onAdd}
                >
                  <Plus size={14} aria-hidden="true" /> Add your first contract
                </Button>
              )}
            </div>
          )}
          {upcoming.length > 4 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-(--space-panel) py-2.5 text-xs text-muted-foreground">
              <span>Showing 4 of {upcoming.length} expiring contracts</span>
              <button
                type="button"
                className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border-0 bg-transparent px-[5px] py-1 text-xs font-semibold whitespace-nowrap text-primary transition-colors duration-[160ms] hover:bg-accent hover:text-[#383f9e]"
                onClick={() => onFilter('Expiring soon')}
              >
                See all <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </Card>

        <Card className="min-w-0" aria-labelledby="dashboard-distribution">
          <div className="flex items-start justify-between gap-3 px-(--space-panel) pt-5 pb-[17px] [&>div]:min-w-0 [&>button]:flex-none @max-[480px]/pactly-dashboard:gap-2 @max-[480px]/pactly-dashboard:px-3.5 @max-[480px]/pactly-dashboard:pt-4 @max-[480px]/pactly-dashboard:pb-3.5 @max-[285px]/pactly-dashboard:flex-wrap">
            <div>
              <CardTitle id="dashboard-distribution">
                Contract overview
              </CardTitle>
              <CardDescription>
                Distribution by contract status.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary"
              aria-label="View all contracts"
              onClick={() => onFilter('All')}
            >
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </div>
          <div className="grid grid-cols-[minmax(116px,146px)_minmax(0,1fr)] items-center gap-4 px-(--space-panel) pt-2 pb-[22px] @max-[990px]/pactly-dashboard:grid-cols-[minmax(116px,146px)_minmax(0,220px)] @max-[990px]/pactly-dashboard:justify-center @max-[990px]/pactly-dashboard:gap-7 @max-[480px]/pactly-dashboard:grid-cols-[minmax(100px,130px)_minmax(0,1fr)] @max-[480px]/pactly-dashboard:gap-3 @max-[480px]/pactly-dashboard:px-3.5 @max-[480px]/pactly-dashboard:pt-1.5 @max-[480px]/pactly-dashboard:pb-[18px] @max-[285px]/pactly-dashboard:grid-cols-1">
            <div
              className="relative grid aspect-square w-full max-w-[146px] place-items-center justify-self-center rounded-full before:absolute before:inset-[15%] before:rounded-full before:bg-card @max-[285px]/pactly-dashboard:max-w-[130px]"
              style={{
                background: total
                  ? `conic-gradient(${segments.join(', ')})`
                  : 'var(--muted, #eef1f5)',
              }}
              aria-hidden="true"
            >
              <div className="relative max-w-[70%] min-w-0 text-center [&_strong]:block [&_strong]:text-[length:clamp(20px,6cqi,29px)] [&_strong]:leading-[1.1] [&_strong]:font-bold [&_strong]:tracking-[-.04em] [&_strong]:text-foreground [&_strong]:tabular-nums [&_strong]:[overflow-wrap:anywhere] [&_span]:mt-[5px] [&_span]:block [&_span]:text-[10px]/[1.25] [&_span]:text-muted-foreground">
                <strong>{total}</strong>
                <span>Total contracts</span>
              </div>
            </div>
            <ul
              className="m-0 grid min-w-0 list-none gap-[3px] p-0"
              aria-label="Contracts by status"
            >
              {distribution.map(({ label, color, count }) => (
                <li key={label}>
                  <button
                    type="button"
                    className="grid min-h-9 w-full grid-cols-[9px_minmax(0,1fr)_auto] items-center gap-2 rounded-[7px] border-0 bg-transparent px-2 py-1.5 text-left text-(--text-secondary) transition-colors duration-[160ms] hover:bg-(--surface-subtle) hover:text-primary [&_strong]:text-[13px] [&_strong]:font-[650] [&_strong]:text-foreground [&_strong]:tabular-nums @max-[480px]/pactly-dashboard:gap-1.5 @max-[480px]/pactly-dashboard:px-1"
                    onClick={() => onFilter(label)}
                    aria-label={`${label}: ${count} contracts`}
                  >
                    <span
                      className="size-[9px] rounded-full"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 text-xs [overflow-wrap:anywhere]">
                      {label}
                    </span>
                    <strong>{count}</strong>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </div>
  )
}
