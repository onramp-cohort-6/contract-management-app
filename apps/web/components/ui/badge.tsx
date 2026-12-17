import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const badgeClass =
  'badge inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-[11px]/4 font-semibold text-muted-foreground [overflow-wrap:anywhere]'

const badgeVariants = cva(badgeClass, {
  variants: {
    variant: {
      default: '',
      success: 'bg-emerald-50 text-emerald-800',
      warning: 'bg-amber-50 text-amber-800',
      destructive: 'bg-rose-50 text-rose-800',
    },
  },
  defaultVariants: { variant: 'default' },
})

export function Badge({
  className,
  variant,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}
