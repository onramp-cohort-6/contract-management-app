'use client'

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cn } from '@/lib/utils'

export const Dialog = DialogPrimitive.Root

export function DialogContent({
  className,
  children,
  ...props
}: Omit<DialogPrimitive.Popup.Props, 'className'> & { className?: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 overscroll-contain bg-slate-950/45 motion-safe:animate-[fade-in_0.16s_ease-out]"
      />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          'flex max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[680px] min-w-0 flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border border-border bg-card shadow-2xl motion-safe:animate-[dialog-in_0.18s_ease-out] [&>form]:flex [&>form]:min-h-0 [&>form]:flex-1 [&>form]:flex-col max-[520px]:max-h-[calc(100dvh-20px)] max-[520px]:w-[calc(100%-20px)] fixed top-1/2 left-1/2 z-[51] -translate-x-1/2 -translate-y-1/2 outline-none',
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}

export function DialogTitle({
  className,
  ...props
}: Omit<DialogPrimitive.Title.Props, 'className'> & { className?: string }) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        'text-base font-semibold tracking-tight [overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  )
}

export function DialogDescription({
  className,
  ...props
}: Omit<DialogPrimitive.Description.Props, 'className'> & {
  className?: string
}) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        'mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    />
  )
}
