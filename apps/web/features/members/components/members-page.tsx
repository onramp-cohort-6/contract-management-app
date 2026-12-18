'use client'
import {
  membersTableClass,
  invitationsTableClass,
  pageHeadingClass,
  tableWrapClass,
  emptyClass,
} from '@/components/layout-classes'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import type { DemoSession } from '@/features/workspace/demo-session'
import {
  changeWorkspaceMember,
  createWorkspaceInvitation,
  managedWorkspace,
  revokeWorkspaceInvitation,
} from '@/features/workspace/workspace-management'
import { InviteDialog } from './invite-dialog'
import { InvitationTable } from './invitation-table'
import { MemberTable } from './member-table'
import { MembersSkeleton } from './members-skeleton'

export function MembersPage() {
  const { ready, organization, session, owner, persistSession } = useWorkspace()
  const notify = useNotification()
  const [tab, setTab] = useState<'Members' | 'Invitations'>('Members')
  const [dialog, setDialog] = useState<
    { type: 'invite' } | { type: 'remove'; id: string } | null
  >(null)
  const close = () => setDialog(null)
  const membersSelected = tab === 'Members'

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
      <div className={`${pageHeadingClass}`}>
        <div>
          <h1>Members</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            Manage the people in your workspace.
          </p>
        </div>
        {owner && (
          <Button onClick={() => setDialog({ type: 'invite' })}>
            <Plus size={15} /> Invite member
          </Button>
        )}
      </div>
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === 'Members' || next === 'Invitations') setTab(next)
        }}
      >
        <TabsList aria-label="Member sections">
          <TabsTrigger value="Members">
            Members{' '}
            <span className="ml-[5px] text-[#a5aebb]">{members.length}</span>
          </TabsTrigger>
          <TabsTrigger value="Invitations">
            Invitations{' '}
            <span className="ml-[5px] text-[#a5aebb]">
              {invitations.length}
            </span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value={tab}>
          <Card>
            <CardHeader>
              <div>
                <CardTitle>
                  {membersSelected ? 'Workspace members' : 'Invitations'}
                </CardTitle>
                <CardDescription>
                  {membersSelected
                    ? 'People who have access to this workspace.'
                    : 'Manage invitations to your workspace.'}
                </CardDescription>
              </div>
            </CardHeader>
            <div
              className={`${tableWrapClass} ${membersSelected ? membersTableClass : invitationsTableClass}`}
            >
              {membersSelected ? (
                <MemberTable
                  members={members}
                  owner={owner}
                  onRemove={(id) => {
                    if (owner) setDialog({ type: 'remove', id })
                  }}
                  onRoleChange={(member, role) =>
                    save(
                      (current) =>
                        changeWorkspaceMember(
                          current,
                          workspace.id,
                          member.id,
                          role,
                        ),
                      'Member role updated',
                    )
                  }
                />
              ) : (
                <InvitationTable
                  invitations={invitations}
                  owner={owner}
                  onRevoke={(id) =>
                    save(
                      (current) =>
                        revokeWorkspaceInvitation(current, workspace.id, id),
                      'Invitation revoked',
                    )
                  }
                />
              )}
              {!membersSelected && !invitations.length && (
                <div className={`${emptyClass}`}>
                  <strong>No invitations yet</strong>
                  <p>Invite someone to collaborate in your workspace.</p>
                </div>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
      {owner && dialog?.type === 'invite' && (
        <InviteDialog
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
