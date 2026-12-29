'use client'
import { useState } from 'react'
import { today } from '@/lib/dates'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import type { DemoSession } from '@/features/workspace/demo-session'
import {
  changeWorkspaceMember,
  createWorkspaceInvitation,
  invitationEmailConflict,
  managedWorkspace,
  revokeWorkspaceInvitation,
} from '@/features/workspace/workspace-management'
import { InviteDialog } from './invite-dialog'
import { MembersPanel } from './members-panel'
import { MembersSkeleton } from './members-skeleton'

export function MembersPage() {
  const { ready, organization, session, owner, persistSession } = useWorkspace()
  const notify = useNotification()
  const [tab, setTab] = useState<'Members' | 'Invitations'>('Members')
  const [dialog, setDialog] = useState<
    { type: 'invite' } | { type: 'remove'; id: string } | null
  >(null)
  const close = () => setDialog(null)

  if (!ready) return <MembersSkeleton />
  const workspace = managedWorkspace(session, organization.id)
  if (!workspace)
    return <p role="status">Members are unavailable in this workspace.</p>
  const { members, invitations } = workspace

  function save(
    update: (current: DemoSession) => DemoSession,
    message: string,
  ) {
    try {
      persistSession(update)
      notify(message)
      return true
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : 'The workspace change could not be saved.',
      )
      return false
    }
  }

  return (
    <>
      <MembersPanel
        members={members}
        invitations={invitations.map((invitation) => ({
          ...invitation,
          status:
            invitation.status === 'Pending' && invitation.expiry < today()
              ? 'Expired'
              : invitation.status,
        }))}
        owner={owner}
        showInvitations
        tab={tab}
        setTab={setTab}
        onInvite={() => setDialog({ type: 'invite' })}
        onRemove={(id) => {
          if (owner) setDialog({ type: 'remove', id })
        }}
        onRoleChange={(member, role) =>
          save(
            (current) =>
              changeWorkspaceMember(current, workspace.id, member.id, role),
            'Member role updated',
          )
        }
        onRevoke={(id) =>
          save(
            (current) => revokeWorkspaceInvitation(current, workspace.id, id),
            'Invitation revoked',
          )
        }
      />
      {owner && dialog?.type === 'invite' && (
        <InviteDialog
          emailConflict={(email) => invitationEmailConflict(workspace, email)}
          onClose={close}
          onSubmit={(email, role) => {
            try {
              persistSession((current) =>
                createWorkspaceInvitation(current, workspace.id, email, role),
              )
            } catch (error) {
              return error instanceof Error
                ? error.message
                : 'The invitation could not be created.'
            }
            setTab('Invitations')
            close()
            notify('Invitation created')
          }}
        />
      )}
      {owner && dialog?.type === 'remove' && (
        <ConfirmationDialog
          title="Remove member?"
          description="They will lose access to this workspace."
          confirmLabel="Remove member"
          destructive
          onClose={close}
          onConfirm={() => {
            if (
              save(
                (current) =>
                  changeWorkspaceMember(current, workspace.id, dialog.id),
                'Member removed',
              )
            )
              close()
          }}
        />
      )}
    </>
  )
}
