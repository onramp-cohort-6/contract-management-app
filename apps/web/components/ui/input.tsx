import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** Shared shadcn-style input, retaining native form and file input behavior. */
export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        'w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2.5 text-sm text-foreground transition-colors placeholder:text-[#7b8798] focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/15 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive/15',
        type !== 'file' && 'min-h-10',
        className,
      )}
      {...props}
    />
  )
}
