'use client'
import {
  modalBodyClass,
  fieldClass,
  modalFooterClass,
} from '@/components/layout-classes'

import { useState } from 'react'
import { Modal } from '@/components/modal'
import { PactlySelect } from '@/components/pactly-select'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { roleSchema, type Role } from '@/lib/demo-models'

export function InviteDialog({
  onClose,
  onSubmit,
}: {
  onClose: () => void
  onSubmit: (email: string, role: Role) => string | undefined
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('Editor')
  const [error, setError] = useState('')

  return (
    <Modal
      title="Invite a member"
      description="Invite a teammate to collaborate in your workspace."
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const issue = onSubmit(email.trim(), role)
          if (issue) setError(issue)
        }}
      >
        <div className={`${modalBodyClass}`}>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 [&>*]:min-w-0">
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="invite-email">Email address</Label>
              <Input
                id="invite-email"
                type="email"
                required
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setError('')
                }}
                placeholder="teammate@company.com"
              />
            </div>
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="invite-role">Role</Label>
              <PactlySelect
                id="invite-role"
                value={role}
                items={roleSchema.options}
                onValueChange={setRole}
              />
              <small>Invitations are simulated; no email will be sent.</small>
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {error}
            </p>
          )}
        </div>
        <div className={`${modalFooterClass}`}>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Create invitation</Button>
        </div>
      </form>
    </Modal>
  )
}
