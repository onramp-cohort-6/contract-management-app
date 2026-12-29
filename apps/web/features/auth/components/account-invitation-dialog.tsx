'use client'
import {
  FieldError,
  fieldErrorProps,
  useFieldValidation,
} from '@/components/field-error'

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
  const validation = useFieldValidation((data) => {
    const parsed = acceptInvitationRequestSchema.safeParse({
      token: String(data.get('token') ?? '').trim(),
    })
    return parsed.success ? {} : { token: parsed.error.issues[0].message }
  })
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
        noValidate
        onChange={validation.revalidate}
        onSubmit={async (event) => {
          event.preventDefault()
          if (submitting.current || !validation.check(event.currentTarget))
            return
          const token = String(
            new FormData(event.currentTarget).get('token') ?? '',
          ).trim()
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
              {...fieldErrorProps(
                'accept-invitation-code',
                validation.errors.token,
              )}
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
            <FieldError
              id="accept-invitation-code"
              message={validation.errors.token}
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
