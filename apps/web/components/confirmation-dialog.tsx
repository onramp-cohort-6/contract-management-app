'use client'
import { modalBodyClass, modalFooterClass } from '@/components/layout-classes'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from './modal'

export function ConfirmationDialog({
  title,
  description,
  children,
  confirmLabel,
  destructive,
  onClose,
  onConfirm,
  busy = false,
}: {
  title: string
  description: string
  children?: ReactNode
  confirmLabel: string
  destructive?: boolean
  onClose: () => void
  onConfirm: () => void
  busy?: boolean
}) {
  return (
    <Modal
      title={title}
      description={description}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      {children && (
        <div className={`${modalBodyClass}`}>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {children}
          </p>
        </div>
      )}
      <div className={`${modalFooterClass}`}>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant={destructive ? 'destructive' : 'default'}
          onClick={onConfirm}
          disabled={busy}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}
