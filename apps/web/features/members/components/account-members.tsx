'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  createInvitationRequestSchema,
  type OrganizationInvitation,
  type OrganizationMember,
} from '@pactly/contracts'
import { ApiError, errorMessage } from '@/lib/api-client'
import type { AccountRequest } from '@/features/auth/session-client'
import { Button } from '@/components/ui/button'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { accountRoles, roleLabels } from '@/features/workspace/account-roles'
import {
  invitationAttemptSchema,
  findMatchingInvitation,
  type InvitationAttempt,
} from '../invitation-attempt'
import type { Role } from '@/lib/demo-models'
import { MembersPanel, type MembersTab } from './members-panel'
import { InviteDialog } from './invite-dialog'
import { MembersSkeleton } from './members-skeleton'

const statusLabels = {
  pending: 'Pending',
  accepted: 'Accepted',
  expired: 'Expired',
  revoked: 'Revoked',
} as const

export function AccountMembers({
  organizationId,
  userId,
  owner,
  request,
  reconcile,
  attemptKey,
  acceptAction,
}: {
  organizationId: string
  userId: string
  owner: boolean
  request: AccountRequest
  reconcile: () => Promise<void>
  attemptKey: string
  acceptAction: ReactNode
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
  const [attempt, setAttempt] = useState(() => {
    try {
      const raw = sessionStorage.getItem(attemptKey)
      return raw
        ? invitationAttemptSchema.safeParse(JSON.parse(raw)).data
        : undefined
    } catch {
      return undefined
    }
  })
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
    if (attempt || !invitations || !owner)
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
    if (!attempt || running.current) return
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

  if (!members)
    return rosterError ? (
      <div className="space-y-3">
        <h1>Members</h1>
        <p role="alert">{rosterError}</p>
        {mutationError && <p role="alert">{mutationError}</p>}
        <Button
          onClick={() => {
            setRosterError('')
            void refresh()
          }}
        >
          Retry
        </Button>
      </div>
    ) : (
      <MembersSkeleton />
    )

  return (
    <>
      <MembersPanel
        owner={owner}
        tab={tab}
        setTab={setTab}
        busy={busy}
        invitationError={owner && !invitations}
        loadingInvitations={owner && !invitations && !invitationError}
        actions={acceptAction}
        members={members.map(({ id, user, role, joinedAt }) => ({
          id,
          name: user.name,
          email: user.email,
          role: roleLabels[role],
          joined: joinedAt.slice(0, 10),
        }))}
        invitations={(owner ? (invitations ?? []) : []).map((invitation) => ({
          id: invitation.id,
          email: invitation.email,
          role: roleLabels[invitation.role],
          status: statusLabels[invitation.status],
          expiry: invitation.expiresAt.slice(0, 10),
        }))}
        message={
          (mutationError ||
            notice ||
            (owner && (invitationError || attempt))) && (
            <div className="mb-3 space-y-2 text-sm">
              {mutationError && (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 leading-relaxed text-destructive [overflow-wrap:anywhere]"
                >
                  {mutationError}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  className="rounded-lg border border-border bg-card px-3 py-2.5 leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
                >
                  {notice}
                </p>
              )}
              {owner && invitationError && (
                <div className="flex flex-wrap gap-2">
                  <p role="alert">{invitationError}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void refresh()}
                  >
                    Retry invitation list
                  </Button>
                </div>
              )}
              {owner && attempt && (
                <div className="space-y-2 rounded-lg border border-border bg-card p-3 [overflow-wrap:anywhere]">
                  <p>
                    Check the invitation attempt for {attempt.email} before
                    sending another.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void checkAttempt()}
                  >
                    Check invitation status
                  </Button>
                  {checked && (
                    <>
                      <p role="status">
                        {checked === 'matching'
                          ? 'A matching invitation exists. The original request and email delivery are still unconfirmed.'
                          : 'No matching invitation was found. The original request may still finish.'}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => saveAttempt()}
                      >
                        Dismiss attempt
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        }
        inviteDisabled={Boolean(attempt)}
        onInvite={() => setDialog({ type: 'invite' })}
        onRemove={(id) => setDialog({ type: 'remove', id })}
        onRevoke={(id) => setDialog({ type: 'revoke', id })}
        onRoleChange={(member, role) => {
          if (role === member.role) return
          void mutate(
            () =>
              request(async (api) => {
                await api.changeMemberRole(organizationId, member.id, {
                  role: accountRoles[role],
                })
              }),
            'Member role updated.',
            members.some(
              ({ id, user }) => id === member.id && user.id === userId,
            ),
          )
        }}
      />
      {owner && dialog?.type === 'invite' && (
        <InviteDialog
          account
          onClose={() => setDialog(null)}
          onSubmit={sendInvitation}
        />
      )}
      {owner && dialog && dialog.type !== 'invite' && (
        <ConfirmationDialog
          title={
            dialog.type === 'remove' ? 'Remove member?' : 'Revoke invitation?'
          }
          description={
            dialog.type === 'remove'
              ? 'They will lose access to this workspace.'
              : 'The invitation code will stop working.'
          }
          confirmLabel={
            dialog.type === 'remove' ? 'Remove member' : 'Revoke invitation'
          }
          destructive
          onClose={() => setDialog(null)}
          onConfirm={() => {
            if (dialog.type === 'remove')
              void mutate(
                () =>
                  request((api) => api.removeMember(organizationId, dialog.id)),
                'Member removed.',
                members.some(
                  ({ id, user }) => id === dialog.id && user.id === userId,
                ),
              )
            else
              void mutate(
                () =>
                  request((api) =>
                    api.revokeInvitation(organizationId, dialog.id),
                  ),
                'Invitation revoked.',
              )
          }}
        />
      )}
    </>
  )
}
