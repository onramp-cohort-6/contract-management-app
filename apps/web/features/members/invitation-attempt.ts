import type { OrganizationInvitation } from '@pactly/contracts'
import { createInvitationRequestSchema } from '@pactly/contracts'
import { z } from 'zod'

export const invitationAttemptSchema = createInvitationRequestSchema.extend({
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
