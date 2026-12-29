'use client'
import { normalizedEmailSchema } from '@pactly/contracts'
import { z } from 'zod'
import {
  fieldErrorProps,
  FieldError,
  useFieldValidation,
} from '@/components/field-error'
import {
  modalBodyClass,
  fieldClass,
  modalFooterClass,
} from '@/components/layout-classes'

import { useRef, useState } from 'react'
import { Modal } from '@/components/modal'
import { PactlySelect } from '@/components/pactly-select'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { roleSchema, type Role } from '@/lib/demo-models'

export function InviteDialog({
  onClose,
  onSubmit,
  emailConflict,
  account,
}: {
  onClose: () => void
  emailConflict: (email: string) => string | undefined
  onSubmit: (
    email: string,
    role: Role,
  ) => string | undefined | Promise<string | undefined>
  account?: boolean
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('Editor')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const validation = useFieldValidation((data) => {
    const value = String(data.get('email') ?? '')
      .trim()
      .toLowerCase()
    const parsed = (
      account ? normalizedEmailSchema : z.email('Enter a valid email address.')
    ).safeParse(value)
    if (!parsed.success) return { email: parsed.error.issues[0].message }
    const issue = emailConflict(parsed.data)
    return issue ? { email: issue } : {}
  })
  const submitting = useRef(false)
  const emailInput = useRef<HTMLInputElement>(null)

  return (
    <Modal
      title="Invite a member"
      className="max-w-md"
      initialFocus={emailInput}
      description="Invite a teammate to collaborate in your workspace."
      onClose={() => {
        if (!submitting.current) onClose()
      }}
    >
      <form
        noValidate
        onChange={validation.revalidate}
        onSubmit={async (event) => {
          event.preventDefault()
          if (submitting.current || !validation.check(event.currentTarget))
            return
          submitting.current = true
          setBusy(true)
          try {
            const issue = await onSubmit(email.trim(), role)
            if (issue) setError(issue)
          } finally {
            submitting.current = false
            setBusy(false)
          }
        }}
      >
        <div className={`${modalBodyClass}`}>
          <div className="grid gap-4 [&>*]:min-w-0">
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="invite-email">Email address</Label>
              <Input
                {...fieldErrorProps('invite-email', validation.errors.email)}
                id="invite-email"
                name="email"
                ref={emailInput}
                type="email"
                required
                disabled={busy}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setError('')
                }}
                placeholder="teammate@company.com"
              />
              <FieldError id="invite-email" message={validation.errors.email} />
            </div>
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="invite-role">Role</Label>
              <PactlySelect
                id="invite-role"
                value={role}
                disabled={busy}
                items={roleSchema.options}
                onValueChange={setRole}
              />
              <small>
                {account
                  ? 'Pactly will attempt to email a code that expires in seven days.'
                  : 'Invitations are simulated; no email will be sent.'}
              </small>
            </div>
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
        <div className={`${modalFooterClass}`}>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create invitation'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
