import {
  membersTableClass,
  invitationsTableClass,
  pageHeadingClass,
  tableWrapClass,
  emptyClass,
} from '@/components/layout-classes'
import { Plus } from 'lucide-react'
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
  showInvitations?: boolean
}) {
  const active = showInvitations ? tab : 'Members'
  const membersSelected = active === 'Members'
  return (
    <>
      <div className={pageHeadingClass}>
        <div>
          <h1>Members</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            Manage the people in your workspace.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {actions}
          {owner && (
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
            <span className="ml-[5px] text-[#a5aebb]">{members.length}</span>
          </TabsTrigger>
          {showInvitations && (
            <TabsTrigger value="Invitations">
              Invitations{' '}
              <span className="ml-[5px] text-[#a5aebb]">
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
              {membersSelected ? (
                <MemberTable
                  members={members}
                  owner={owner}
                  busy={busy}
                  onRemove={onRemove}
                  onRoleChange={onRoleChange}
                />
              ) : (
                !invitationError && (
                  <InvitationTable
                    invitations={invitations}
                    owner={owner}
                    busy={busy}
                    onRevoke={onRevoke}
                  />
                )
              )}
              {membersSelected && !members.length && (
                <div className={emptyClass}>No members to display.</div>
              )}
              {!membersSelected && !invitationError && !invitations.length && (
                <div className={emptyClass}>
                  <strong>No invitations yet</strong>
                  <p>Invite someone to collaborate in your workspace.</p>
                </div>
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  )
}
