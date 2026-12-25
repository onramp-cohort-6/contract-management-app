import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createInvitationRequestSchema } from '@pactly/contracts'
import type { WorkspaceScope } from '@/features/workspace/workspace-scope'
import {
  freshData,
  invitationOptions,
  rosterOptions,
  memberMutation,
  needsAccessRefresh,
  type MemberChange,
} from './member-queries'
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
  scope,
  isCurrent,
  isAccountCurrent,
  owner,
  request,
  reconcile,
  attemptKey,
}: {
  scope: WorkspaceScope
  isCurrent: () => boolean
  isAccountCurrent: () => boolean
  owner: boolean
  request: AccountRequest
  reconcile: (showLoading?: boolean) => Promise<void>
  attemptKey: string
}) {
  const client = useQueryClient()
  const roster = useQuery(rosterOptions(scope, request))
  const issued = useQuery(invitationOptions(scope, request, owner))
  const members = freshData(roster)
  const invitations = owner ? freshData(issued) : undefined
  const rosterError =
    roster.error && !roster.isFetching ? errorMessage(roster.error) : ''
  const invitationError =
    issued.error && !issued.isFetching ? errorMessage(issued.error) : ''
  const mutation = useMutation(
    memberMutation(
      scope,
      request,
      client,
      isCurrent,
      isAccountCurrent,
      reconcile,
    ),
  )
  const accessError = [roster.error, issued.error].find(needsAccessRefresh)
  const handled = useRef<unknown>(null)
  useEffect(() => {
    if (accessError && handled.current !== accessError && isCurrent())
      void reconcile()
    handled.current = accessError
  }, [accessError, isCurrent, reconcile])
  const [tab, setTab] = useState<MembersTab>('Members')
  const [dialog, setDialog] = useState<
    { type: 'invite' } | { type: 'remove' | 'revoke'; id: string } | null
  >(null)
  const [mutationError, setMutationError] = useState('')
  const [notice, setNotice] = useState('')
  const [checking, setChecking] = useState(false)
  const busy = checking || mutation.isPending
  const [attempt, setAttempt] = useState(() =>
    readInvitationAttempt(attemptKey),
  )
  const [checked, setChecked] = useState<'matching' | 'none'>()
  // A previous Members mount may have resolved the attempt during this read.
  useEffect(() => {
    if (invitations && !readInvitationAttempt(attemptKey)) {
      setAttempt(undefined)
      setChecked(undefined)
    }
  }, [attemptKey, invitations, issued.dataUpdatedAt])

  const running = useRef(false)
  async function refreshInvitations() {
    if (!owner || !isCurrent()) return
    const result = await issued.refetch()
    if (isCurrent() && result.isSuccess) return result.data
  }

  function saveAttempt(next?: InvitationAttempt) {
    if (next) sessionStorage.setItem(attemptKey, JSON.stringify(next))
    else sessionStorage.removeItem(attemptKey)
    setAttempt(next)
    setChecked(undefined)
  }

  async function mutate(
    change: Exclude<MemberChange, { type: 'invite' }>,
    success: string,
  ) {
    if (running.current || !owner) return
    running.current = true
    setMutationError('')
    setNotice('')
    setDialog(null)
    try {
      await mutation.mutateAsync(change)
      if (!isCurrent()) return
      if (success) setNotice(success)
    } catch (cause) {
      if (!isCurrent()) return
      const message = errorMessage(cause)
      setMutationError(
        cause instanceof ApiError && (!cause.status || cause.status >= 500)
          ? `${message} Check the roster or invitation list before retrying.`
          : message,
      )
    } finally {
      running.current = false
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
      await mutation.mutateAsync({ type: 'invite', input })
      if (!isCurrent()) return
      saveAttempt()
      setNotice('Invitation created. Email delivery is not confirmed.')
    } catch (cause) {
      if (!isCurrent()) return
      if (
        cause instanceof ApiError &&
        cause.status &&
        [400, 401, 403, 404, 409, 429].includes(cause.status)
      ) {
        saveAttempt()
        return cause.message
      }
      setNotice(
        'The invitation result could not be confirmed. Check its status before trying again.',
      )
    }
    setDialog(null)
    setTab('Invitations')
  }

  async function checkAttempt() {
    if (!attempt || attempt === 'unreadable' || running.current) return
    running.current = true
    setChecking(true)
    setChecked(undefined)
    try {
      const current = await refreshInvitations()
      if (!current) return
      setChecked(findMatchingInvitation(attempt, current) ? 'matching' : 'none')
    } finally {
      running.current = false
      setChecking(false)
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
    mutationError,
    setMutationError,
    invitationError,
    notice,
    busy,
    attempt,
    checked: invitations ? checked : undefined,
    refreshRoster: roster.refetch,
    refreshInvitations,
    mutate,
    saveAttempt,
    sendInvitation,
    checkAttempt,
  }
}
