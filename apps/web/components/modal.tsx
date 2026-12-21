'use client'

import type { ComponentProps, ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'

export function Modal({
  title,
  description,
  onClose,
  children,
  className,
  initialFocus,
}: {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  className?: string
  initialFocus?: ComponentProps<typeof DialogContent>['initialFocus']
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className={className} initialFocus={initialFocus}>
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border p-5 max-[520px]:p-4">
          <div>
            <DialogTitle>{title}</DialogTitle>
            {description && (
              <DialogDescription>{description}</DialogDescription>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon-lg"
            className="icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary"
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={17} />
          </Button>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  )
}
