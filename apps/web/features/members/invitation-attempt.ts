import type { OrganizationInvitation } from '@pactly/contracts'
import { createInvitationRequestSchema } from '@pactly/contracts'
import { ApiError } from '@/lib/api-client'
import { z } from 'zod'

export const invitationAttemptSchema = createInvitationRequestSchema.extend({
  id: z.uuid().optional(),
  previousIds: z.array(z.uuid()),
})
export type InvitationAttempt = z.infer<typeof invitationAttemptSchema>

export function findMatchingInvitation(
  attempt: InvitationAttempt,
  invitations: OrganizationInvitation[],
) {
  return invitations.find(
    ({ id, email, role }) =>
      email === attempt.email &&
      role === attempt.role &&
      !attempt.previousIds.includes(id),
  )
}

export function readInvitationAttempt(key: string) {
  try {
    const raw = sessionStorage.getItem(key)
    return raw === null
      ? undefined
      : invitationAttemptSchema.parse(JSON.parse(raw))
  } catch {
    return 'unreadable' as const
  }
}

export function dismissInvitationAttempt(
  clear: () => void,
  setError: (update: (previous: string) => string) => void,
) {
  const message = 'Pactly could not dismiss the saved attempt in this tab.'
  try {
    clear()
    setError((previous) => (previous === message ? '' : previous))
  } catch {
    setError(() => message)
  }
}

export function settleInvitationAttempt(
  key: string,
  expected: string,
  error?: unknown,
) {
  if (error !== undefined && !definitiveInvitationRejection(error)) return false
  if (sessionStorage.getItem(key) !== expected) return false
  sessionStorage.removeItem(key)
  if (typeof window !== 'undefined')
    window.dispatchEvent(
      new CustomEvent('pactly:invitation-settled', { detail: key }),
    )
  return true
}

export function isStoredInvitationAttempt(
  key: string,
  attempt: InvitationAttempt,
) {
  return (
    JSON.stringify(readInvitationAttempt(key)) ===
    JSON.stringify(invitationAttemptSchema.parse(attempt))
  )
}

export function subscribeToInvitationAttempt(
  key: string,
  onChange: (attempt: ReturnType<typeof readInvitationAttempt>) => void,
) {
  const target = window
  function notify() {
    onChange(readInvitationAttempt(key))
  }
  function onSettled(event: Event) {
    if (event instanceof CustomEvent && event.detail === key) notify()
  }
  target.addEventListener('pactly:invitation-settled', onSettled)
  notify()
  return () =>
    target.removeEventListener('pactly:invitation-settled', onSettled)
}

export function definitiveInvitationRejection(
  error: unknown,
): error is ApiError {
  return (
    error instanceof ApiError &&
    [400, 401, 403, 404, 409, 429].includes(error.status ?? 0)
  )
}
