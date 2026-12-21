'use client'

import { useRef, useState } from 'react'
import type { CreateOrganizationIntent } from '@pactly/contracts'
import { Modal } from '@/components/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  fieldClass,
  modalBodyClass,
  modalFooterClass,
} from '@/components/layout-classes'
import { errorMessage } from '@/lib/api-client'

export function OrganizationDialog({
  create,
  onClose,
  pending,
}: {
  create: (name: string) => Promise<void>
  onClose: () => void
  pending?: CreateOrganizationIntent
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const nameInput = useRef<HTMLInputElement>(null)
  const close = () => {
    if (!submitting.current) onClose()
  }
  return (
    <Modal
      title="Create an organization"
      description="Start a workspace for your team."
      onClose={close}
      className="max-w-md"
      initialFocus={nameInput}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (submitting.current) return
          const name = String(
            new FormData(event.currentTarget).get('name') ?? '',
          )
          submitting.current = true
          setBusy(true)
          setError('')
          try {
            await create(name)
          } catch (cause) {
            setError(errorMessage(cause))
          } finally {
            submitting.current = false
            setBusy(false)
          }
        }}
      >
        <div className={`${modalBodyClass} space-y-3`}>
          <div className={fieldClass}>
            <Label htmlFor="new-organization">Organization name</Label>
            <Input
              name="name"
              ref={nameInput}
              id="new-organization"
              required
              maxLength={200}
              disabled={busy}
              defaultValue={pending?.name}
              readOnly={Boolean(pending)}
            />
          </div>
          {pending && !busy && (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm leading-relaxed text-muted-foreground">
              Retry this request to check whether the organization was created.
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive [overflow-wrap:anywhere]"
            >
              {error}
            </p>
          )}
        </div>
        <div className={modalFooterClass}>
          <Button
            variant="outline"
            type="button"
            disabled={busy}
            onClick={close}
          >
            {pending ? 'Close' : 'Cancel'}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy
              ? 'Creating…'
              : pending
                ? 'Retry creation'
                : 'Create organization'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
