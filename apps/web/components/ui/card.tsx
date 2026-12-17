import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-slot="card"
      className={cn(
        'min-w-0 rounded-xl border border-border bg-card shadow-(--shadow-panel)',
        className,
      )}
      {...props}
    />
  )
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        'flex min-w-0 flex-wrap items-start justify-between gap-3 px-[var(--space-panel)] pt-5 pb-4 [&>div:first-child]:min-w-0',
        className,
      )}
      {...props}
    />
  )
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      data-slot="card-title"
      className={cn(
        'text-base font-semibold tracking-tight [overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  )
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      data-slot="card-description"
      className={cn(
        'mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  )
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-content"
      className={cn(
        'min-w-0 px-[var(--space-panel)] pt-1 pb-[var(--space-panel)]',
        className,
      )}
      {...props}
    />
  )
}
