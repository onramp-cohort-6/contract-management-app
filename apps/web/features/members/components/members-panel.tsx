import {
  membersTableClass,
  invitationsTableClass,
  pageHeadingClass,
  tableWrapClass,
} from '@/components/layout-classes'
import { Mail, Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ReactNode } from 'react'
import type { Role } from '@/lib/demo-models'
import { InvitationTable, type InvitationRow } from './invitation-table'
import { MemberTable, type MemberRow } from './member-table'
import { WorkspaceEmptyState } from '@/features/workspace/components/workspace-empty-state'
import { Skeleton } from '@/components/ui/skeleton'

export type MembersTab = 'Members' | 'Invitations'

export function MembersPanel({
  members,
  invitations,
  owner,
  tab,
  setTab,
  onInvite,
  onRemove,
  onRoleChange,
  onRevoke,
  busy,
  actions,
  message,
  invitationError,
  inviteDisabled,
  loadingInvitations,
  showInvitations = owner,
}: {
  members: MemberRow[]
  invitations: InvitationRow[]
  owner: boolean
  tab: MembersTab
  setTab: (tab: MembersTab) => void
  onInvite: () => void
  onRemove: (id: string) => void
  onRoleChange: (member: MemberRow, role: Role) => void
  onRevoke: (id: string) => void
  busy?: boolean
  actions?: ReactNode
  message?: ReactNode
  invitationError?: boolean
  inviteDisabled?: boolean
  loadingInvitations?: boolean
  showInvitations?: boolean
}) {
  const active = showInvitations ? tab : 'Members'
  const membersSelected = active === 'Members'
  const emptyInvitations =
    !membersSelected && !invitationError && !invitations.length
  return (
    <section className="mx-auto w-full max-w-[1100px]">
      <div className={pageHeadingClass}>
        <div>
          <h1>Members</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            Manage the people in your workspace.
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap gap-2 max-[350px]:grid max-[350px]:w-full">
          {actions}
          {owner && !emptyInvitations && (
            <Button
              onClick={onInvite}
              disabled={busy || invitationError || inviteDisabled}
            >
              <Plus size={15} /> Invite member
            </Button>
          )}
        </div>
      </div>
      {message}
      <Tabs
        value={active}
        onValueChange={(next) => {
          if (next === 'Members' || (showInvitations && next === 'Invitations'))
            setTab(next)
        }}
      >
        <TabsList aria-label="Member sections">
          <TabsTrigger value="Members">
            Members{' '}
            <span className="ml-1.5 text-muted-foreground tabular-nums">
              {members.length}
            </span>
          </TabsTrigger>
          {showInvitations && (
            <TabsTrigger value="Invitations">
              Invitations{' '}
              <span className="ml-1.5 text-muted-foreground tabular-nums">
                {invitations.length}
              </span>
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value={active}>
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
              {membersSelected && members.length > 0 && (
                <MemberTable
                  members={members}
                  owner={owner}
                  busy={busy}
                  onRemove={onRemove}
                  onRoleChange={onRoleChange}
                />
              )}
              {!membersSelected &&
                !invitationError &&
                invitations.length > 0 && (
                  <InvitationTable
                    invitations={invitations}
                    owner={owner}
                    busy={busy}
                    onRevoke={onRevoke}
                  />
                )}
              {membersSelected && !members.length && (
                <WorkspaceEmptyState
                  icon={<Users aria-hidden="true" />}
                  title="No members to display"
                  description="People with access to this workspace will appear here."
                />
              )}
              {emptyInvitations && (
                <WorkspaceEmptyState
                  icon={<Mail aria-hidden="true" />}
                  title="No invitations yet"
                  description="Invitations you create and their status will appear here."
                  action={
                    owner && (
                      <Button
                        onClick={onInvite}
                        disabled={busy || inviteDisabled}
                      >
                        <Plus size={16} aria-hidden="true" />
                        Invite member
                      </Button>
                    )
                  }
                />
              )}
              {!membersSelected && loadingInvitations && (
                <div
                  className="space-y-3 p-5"
                  role="status"
                  aria-label="Loading invitations"
                >
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </section>
  )
}
