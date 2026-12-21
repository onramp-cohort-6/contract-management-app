'use client'

import { useRef, useState } from 'react'
import { Modal } from '@/components/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  fieldClass,
  modalBodyClass,
  modalFooterClass,
} from '@/components/layout-classes'
import { ApiError, errorMessage } from '@/lib/api-client'
import { acceptInvitationRequestSchema } from '@pactly/contracts'

export function AccountInvitationDialog({
  email,
  accept,
  onClose,
}: {
  email: string
  accept: (token: string) => Promise<void>
  onClose: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const codeInput = useRef<HTMLInputElement>(null)
  const close = () => {
    if (!submitting.current) onClose()
  }
  return (
    <Modal
      title="Accept invitation"
      description={`Enter the code sent to your verified address. You are signed in as ${email}.`}
      onClose={close}
      className="max-w-md"
      initialFocus={codeInput}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (submitting.current) return
          const token = String(
            new FormData(event.currentTarget).get('token') ?? '',
          ).trim()
          if (!acceptInvitationRequestSchema.safeParse({ token }).success) {
            setError('Enter the invitation code from your email.')
            return
          }
          submitting.current = true
          setBusy(true)
          setError('')
          try {
            await accept(token)
            onClose()
          } catch (cause) {
            const message = errorMessage(cause)
            setError(
              cause instanceof ApiError &&
                (!cause.status || cause.status >= 500)
                ? `${message} Check your workspaces before using the code again.`
                : message,
            )
          } finally {
            submitting.current = false
            setBusy(false)
          }
        }}
      >
        <div className={modalBodyClass}>
          <div className={fieldClass}>
            <Label htmlFor="accept-invitation-code">Invitation code</Label>
            <Input
              id="accept-invitation-code"
              ref={codeInput}
              name="token"
              required
              maxLength={64}
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
            />
          </div>
          {error && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive [overflow-wrap:anywhere]"
            >
              {error}
            </p>
          )}
        </div>
        <div className={modalFooterClass}>
          <Button
            type="button"
            variant="outline"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Accepting…' : 'Join workspace'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
