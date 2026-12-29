'use client'

import type { ReactNode } from 'react'
import type { WorkspaceScope } from '@/features/workspace/workspace-scope'
import type { AccountRequest } from '@/features/auth/session-client'
import { Button } from '@/components/ui/button'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { accountRoles, roleLabels } from '@/features/workspace/account-roles'
import { dismissInvitationAttempt } from '../invitation-attempt'
import { useAccountMembers } from '../use-account-members'
import { MembersPanel } from './members-panel'
import { InviteDialog } from './invite-dialog'
import { MembersSkeleton } from './members-skeleton'

const statusLabels = {
  pending: 'Pending',
  accepted: 'Accepted',
  expired: 'Expired',
  revoked: 'Revoked',
} as const

export function AccountMembers({
  scope,
  isCurrent,
  isAccountCurrent,
  owner,
  request,
  reconcile,
  revalidatingAccess,
  attemptKey,
  acceptAction,
}: {
  scope: WorkspaceScope
  isCurrent: () => boolean
  isAccountCurrent: () => boolean
  owner: boolean
  request: AccountRequest
  reconcile: (showLoading?: boolean) => Promise<void>
  revalidatingAccess: boolean
  attemptKey: string
  acceptAction: ReactNode
}) {
  const {
    members,
    invitations,
    tab,
    setTab,
    dialog,
    setDialog,
    rosterError,
    refreshingRoster,
    mutationError,
    setMutationError,
    invitationError,
    notice,
    busy,
    attempt,
    checked,
    refreshRoster,
    refreshInvitations,
    mutate,
    saveAttempt,
    emailConflict,
    sendInvitation,
    checkAttempt,
  } = useAccountMembers({
    scope,
    isCurrent,
    isAccountCurrent,
    owner,
    request,
    reconcile,
    revalidatingAccess,
    attemptKey,
  })
  if (revalidatingAccess)
    return (
      <>
        <MembersSkeleton />
        <Button variant="outline" onClick={() => void reconcile()}>
          Retry access check
        </Button>
      </>
    )
  if (!members)
    return rosterError ? (
      <div className="space-y-3">
        <h1>Members</h1>
        <p role="alert">{rosterError}</p>
        {mutationError && <p role="alert">{mutationError}</p>}
        <Button onClick={() => void refreshRoster()}>Retry</Button>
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
            refreshingRoster ||
            (owner && (invitationError || attempt))) && (
            <div className="mb-3 space-y-2 text-sm">
              {refreshingRoster && (
                <p role="status" className="sr-only">
                  Refreshing members
                </p>
              )}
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
                    onClick={() => void refreshInvitations()}
                  >
                    Retry invitation list
                  </Button>
                </div>
              )}
              {owner && attempt === 'unreadable' && (
                <div className="space-y-2 rounded-lg border border-border bg-card p-3">
                  <p role="alert">
                    The saved invitation attempt could not be read. Check the
                    invitation list before dismissing it. The original request
                    may still finish.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void refreshInvitations()}
                  >
                    Refresh invitation list
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !invitations}
                    onClick={() =>
                      dismissInvitationAttempt(saveAttempt, setMutationError)
                    }
                  >
                    Dismiss attempt
                  </Button>
                </div>
              )}
              {owner && attempt && attempt !== 'unreadable' && (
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
                        onClick={() =>
                          dismissInvitationAttempt(
                            saveAttempt,
                            setMutationError,
                          )
                        }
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
            {
              type: 'role',
              id: member.id,
              role: accountRoles[role],
              self: members.some(
                ({ id, user }) => id === member.id && user.id === scope.userId,
              ),
            },
            'Member role updated.',
          )
        }}
      />
      {owner && dialog?.type === 'invite' && (
        <InviteDialog
          account
          onClose={() => setDialog(null)}
          emailConflict={emailConflict}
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
                {
                  type: 'remove',
                  id: dialog.id,
                  self: members.some(
                    ({ id, user }) =>
                      id === dialog.id && user.id === scope.userId,
                  ),
                },
                'Member removed.',
              )
            else
              void mutate(
                { type: 'revoke', id: dialog.id },
                'Invitation revoked.',
              )
          }}
        />
      )}
    </>
  )
}
