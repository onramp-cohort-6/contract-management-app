import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createInvitationRequestSchema,
  type OrganizationInvitation,
  type OrganizationMember,
} from '@pactly/contracts'
import { ApiError, errorMessage } from '@/lib/api-client'
import type { AccountRequest } from '@/features/auth/session-client'

import { accountRoles } from '@/features/workspace/account-roles'
import {
  readInvitationAttempt,
  findMatchingInvitation,
  type InvitationAttempt,
} from './invitation-attempt'
import type { Role } from '@/lib/demo-models'

import type { MembersTab } from './components/members-panel'
export function useAccountMembers({
  organizationId,
  owner,
  request,
  reconcile,
  attemptKey,
}: {
  organizationId: string
  owner: boolean
  request: AccountRequest
  reconcile: () => Promise<void>
  attemptKey: string
}) {
  const [members, setMembers] = useState<OrganizationMember[]>()
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>()
  const [tab, setTab] = useState<MembersTab>('Members')
  const [dialog, setDialog] = useState<
    { type: 'invite' } | { type: 'remove' | 'revoke'; id: string } | null
  >(null)
  const [rosterError, setRosterError] = useState('')
  const [mutationError, setMutationError] = useState('')
  const [invitationError, setInvitationError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(() =>
    readInvitationAttempt(attemptKey),
  )
  const [checked, setChecked] = useState<'matching' | 'none'>()
  const running = useRef(false)
  const generation = useRef(0)

  const refresh = useCallback(async () => {
    const version = ++generation.current
    try {
      const [roster, issued] = await request((api) =>
        Promise.allSettled([
          api.members(organizationId),
          owner ? api.invitations(organizationId) : Promise.resolve(undefined),
        ]),
      )
      if (generation.current !== version) return
      if (roster.status === 'rejected') throw roster.reason
      setMembers(roster.value.members)
      setRosterError('')
      if (issued.status === 'rejected') {
        const cause: unknown = issued.reason
        setInvitations(undefined)
        setInvitationError(errorMessage(cause))
        if (
          cause instanceof ApiError &&
          [401, 403, 404].includes(cause.status ?? 0)
        )
          await reconcile()
        return
      }
      setInvitations(issued.value?.invitations)
      setInvitationError('')
      return issued.value?.invitations
    } catch (cause) {
      if (generation.current !== version) return
      setMembers(undefined)
      setInvitations(undefined)
      setRosterError(errorMessage(cause))
      if (
        cause instanceof ApiError &&
        (cause.status === 401 || cause.status === 404)
      )
        await reconcile()
    }
  }, [organizationId, owner, reconcile, request])

  useEffect(() => {
    void refresh()
    return () => {
      generation.current++
    }
  }, [refresh])

  function saveAttempt(next?: InvitationAttempt) {
    if (next) sessionStorage.setItem(attemptKey, JSON.stringify(next))
    else sessionStorage.removeItem(attemptKey)
    setAttempt(next)
    setChecked(undefined)
  }

  async function mutate(
    run: () => Promise<void>,
    success: string,
    syncAccess = false,
  ) {
    if (running.current || !owner) return
    running.current = true
    setBusy(true)
    setMutationError('')
    setNotice('')
    setDialog(null)
    try {
      await run()
      if (success) setNotice(success)
    } catch (cause) {
      const message = errorMessage(cause)
      setMutationError(
        cause instanceof ApiError && (!cause.status || cause.status >= 500)
          ? `${message} Check the roster or invitation list before retrying.`
          : message,
      )
      if (
        cause instanceof ApiError &&
        [401, 403, 404].includes(cause.status ?? 0)
      )
        syncAccess = true
    } finally {
      if (syncAccess) await reconcile()
      await refresh()
      running.current = false
      setBusy(false)
    }
  }

  async function sendInvitation(email: string, role: Role) {
    const stored = readInvitationAttempt(attemptKey)
    if (stored) {
      setAttempt(stored)
      setDialog(null)
      setTab('Invitations')
    }
    if (stored || attempt || !invitations || !owner)
      return 'Check your invitation list before creating another invitation.'
    const parsed = createInvitationRequestSchema.safeParse({
      email,
      role: accountRoles[role],
    })
    if (!parsed.success) return 'Enter a valid email address.'
    const input = parsed.data
    if (
      invitations.some(
        (invitation) =>
          invitation.email === input.email && invitation.status === 'pending',
      )
    )
      return 'This email already has a pending invitation.'
    setMutationError('')
    setNotice('')
    try {
      saveAttempt({
        ...input,
        previousIds: invitations
          .filter((invitation) => invitation.email === input.email)
          .map(({ id }) => id),
      })
    } catch {
      return 'Pactly could not save the invitation attempt in this tab.'
    }
    try {
      await request((api) => api.createInvitation(organizationId, input))
      saveAttempt()
      setNotice('Invitation created. Email delivery is not confirmed.')
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.status &&
        [400, 401, 403, 404, 409, 429].includes(cause.status)
      ) {
        saveAttempt()
        if ([401, 403, 404].includes(cause.status)) await reconcile()
        await refresh()
        return cause.message
      }
      setNotice(
        'The invitation result could not be confirmed. Check its status before trying again.',
      )
    }
    setDialog(null)
    setTab('Invitations')
    await refresh()
  }

  async function checkAttempt() {
    if (!attempt || attempt === 'unreadable' || running.current) return
    running.current = true
    setBusy(true)
    setChecked(undefined)
    try {
      const current = await refresh()
      if (!current) return
      setChecked(findMatchingInvitation(attempt, current) ? 'matching' : 'none')
    } catch (cause) {
      setInvitationError(errorMessage(cause))
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return {
    members,
    invitations,
    tab,
    setTab,
    dialog,
    setDialog,
    rosterError,
    setRosterError,
    mutationError,
    setMutationError,
    invitationError,
    notice,
    busy,
    attempt,
    checked,
    refresh,
    mutate,
    saveAttempt,
    sendInvitation,
    checkAttempt,
  }
}
