import { pageHeadingClass } from '@/components/layout-classes'
import type { ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function LoadingLayout({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div role="status" aria-label={label} className="min-w-0">
      <div aria-hidden="true">{children}</div>
    </div>
  )
}

export function LoadingHeading({ action = false }: { action?: boolean }) {
  return (
    <div className={`${pageHeadingClass}`}>
      <div className="w-full max-w-72 space-y-2">
        <Skeleton className="h-8 w-36" />
        <Skeleton className="h-4 w-full" />
      </div>
      {action && <Skeleton className="h-10 w-32" />}
    </div>
  )
}

export function LoadingTable({
  columns,
  search = false,
}: {
  columns: number
  search?: boolean
}) {
  return (
    <Card>
      <div className="space-y-2.5 px-[var(--space-panel)] pt-5 pb-4">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-4 w-full max-w-64" />
        {search && <Skeleton className="mt-3 h-10 w-full max-w-72" />}
      </div>
      {Array.from({ length: 5 }, (_, row) => (
        <div
          key={row}
          className="grid grid-flow-col auto-cols-fr items-center gap-4 border-t border-border/70 px-[var(--space-panel)] py-4"
        >
          {Array.from({ length: columns }, (_, col) => (
            <Skeleton
              key={col}
              className={
                col < 2
                  ? 'h-4 w-full max-w-32'
                  : 'hidden h-4 w-full max-w-20 @min-[520px]/workspace:block'
              }
            />
          ))}
        </div>
      ))}
    </Card>
  )
}
