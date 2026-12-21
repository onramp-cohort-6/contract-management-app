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

export function AccountInvitationAction({
  email,
  accept,
}: {
  email: string
  accept: (token: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const close = () => {
    if (!submitting.current) setOpen(false)
  }
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setError('')
          setOpen(true)
        }}
      >
        Accept invitation
      </Button>
      {open && (
        <Modal
          title="Accept invitation"
          description={`Enter the code sent to your verified address. You are signed in as ${email}.`}
          onClose={close}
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
                setOpen(false)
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
                <p role="alert" className="mt-3 text-sm text-destructive">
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
      )}
    </>
  )
}
