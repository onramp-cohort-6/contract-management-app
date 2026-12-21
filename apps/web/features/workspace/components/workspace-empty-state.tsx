import type { ReactNode } from 'react'
import { emptyClass } from '@/components/layout-classes'
import { cn } from '@/lib/utils'

export function WorkspaceEmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(emptyClass, 'gap-2.5 [overflow-wrap:anywhere]', className)}
    >
      {icon}
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  )
}
