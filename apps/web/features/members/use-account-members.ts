import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createInvitationRequestSchema } from '@pactly/contracts'
import type { WorkspaceScope } from '@/features/workspace/workspace-scope'
import {
  freshData,
  memberKeys,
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
  settleInvitationAttempt,
  isStoredInvitationAttempt,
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
  const [revalidating, setRevalidating] = useState(false)
  const reconcileAccess = useCallback(
    async (showLoading?: boolean) => {
      if (!isCurrent() || showLoading) {
        await reconcile(showLoading)
        return
      }
      setRevalidating(true)
      try {
        await reconcile()
      } finally {
        setRevalidating(false)
      }
    },
    [isCurrent, reconcile],
  )
  const members = revalidating ? undefined : freshData(roster, true)
  const invitations = owner && !revalidating ? freshData(issued) : undefined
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
      reconcileAccess,
    ),
  )
  const accessError = [roster.error, issued.error].find(needsAccessRefresh)
  const handled = useRef<unknown>(null)
  useEffect(() => {
    if (accessError && handled.current !== accessError && isCurrent())
      void reconcileAccess()
    handled.current = accessError
  }, [accessError, isCurrent, reconcileAccess])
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
  const [checked, setChecked] = useState<{
    attempt: InvitationAttempt
    revision: number
    matching: boolean
  }>()
  const invitationKey = memberKeys(scope).invitations
  const invitationRevision = () =>
    client.getQueryState(invitationKey)?.dataUpdateCount
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const canUpdatePage = () => mounted.current && isCurrent()

  useEffect(() => {
    function onSettled(event: Event) {
      if (!(event instanceof CustomEvent) || event.detail !== attemptKey) return
      setAttempt(readInvitationAttempt(attemptKey))
      setChecked(undefined)
    }
    window.addEventListener('pactly:invitation-settled', onSettled)
    return () =>
      window.removeEventListener('pactly:invitation-settled', onSettled)
  }, [attemptKey])

  const running = useRef(false)
  async function refreshInvitations() {
    if (!owner || !isCurrent()) return
    const result = await issued.refetch()
    const state = client.getQueryState(invitationKey)
    if (
      canUpdatePage() &&
      result.isSuccess &&
      state?.status === 'success' &&
      state.fetchStatus === 'idle' &&
      state.data === result.data
    )
      return { data: result.data, revision: state.dataUpdateCount }
  }

  function saveAttempt(next?: InvitationAttempt) {
    if (next) sessionStorage.setItem(attemptKey, JSON.stringify(next))
    else sessionStorage.removeItem(attemptKey)
    setAttempt(next ? readInvitationAttempt(attemptKey) : undefined)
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
      if (!canUpdatePage()) return
      if (success) setNotice(success)
    } catch (cause) {
      if (!canUpdatePage()) return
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
    if (!canUpdatePage()) return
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
    const next = {
      ...input,
      id: crypto.randomUUID(),
      previousIds: invitations
        .filter((invitation) => invitation.email === input.email)
        .map(({ id }) => id),
    }
    const persisted = JSON.stringify(next)
    try {
      saveAttempt(next)
    } catch {
      return 'Pactly could not save the invitation attempt in this tab.'
    }
    let failure: unknown
    try {
      await mutation.mutateAsync({ type: 'invite', input })
    } catch (cause) {
      failure = cause
    }
    let settled = false
    try {
      settled = settleInvitationAttempt(attemptKey, persisted, failure)
    } catch {
      // Retain recovery if storage cannot confirm ownership or remove the entry.
    }
    if (!canUpdatePage()) return
    if (settled) {
      setAttempt(undefined)
      setChecked(undefined)
      if (failure instanceof ApiError) return failure.message
      setNotice('Invitation created. Email delivery is not confirmed.')
    } else {
      setAttempt(readInvitationAttempt(attemptKey))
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
      if (
        !current ||
        current.revision !== invitationRevision() ||
        !canUpdatePage() ||
        !isStoredInvitationAttempt(attemptKey, attempt)
      )
        return
      setChecked({
        attempt,
        revision: current.revision,
        matching: Boolean(findMatchingInvitation(attempt, current.data)),
      })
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
    checked:
      invitations &&
      checked &&
      checked.attempt === attempt &&
      checked.revision === invitationRevision() &&
      isStoredInvitationAttempt(attemptKey, checked.attempt)
        ? checked.matching
          ? 'matching'
          : 'none'
        : undefined,
    refreshingRoster: roster.isFetching && Boolean(members),
    refreshRoster: roster.refetch,
    refreshInvitations,
    mutate,
    saveAttempt,
    sendInvitation,
    checkAttempt,
  }
}
