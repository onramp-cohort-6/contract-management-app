'use client'

import { useRouter } from 'next/navigation'
import {
  initialDemoSession,
  type DemoSession,
} from '@/features/workspace/demo-session'
import { useWorkspace } from '@/features/workspace/workspace-provider'
import { today } from '@/lib/demo-data'
import type { Role } from '@/lib/demo-models'
import { AuthScreen } from './auth-screen'

export function WorkspaceSignIn() {
  const router = useRouter()
  const { session, updateSession } = useWorkspace()

  function signIn(
    identity: Pick<
      DemoSession,
      'orgId' | 'accessibleOrgIds' | 'profileName' | 'profileEmail' | 'role'
    >,
    organizations = session.organizations,
  ) {
    updateSession((current) => ({
      ...current,
      ...identity,
      organizations,
      authenticated: true,
    }))
    router.push('/dashboard')
  }

  return (
    <AuthScreen
      organizations={session.organizations}
      onLogin={(email) => {
        const accounts = session.organizations.flatMap((org) => {
          const member = org.members.find(
            (item) => item.email.toLowerCase() === email.trim().toLowerCase(),
          )
          return member ? [{ org, member }] : []
        })
        const account = accounts[0]
        const defaults = initialDemoSession
        signIn({
          orgId: account?.org.id ?? defaults.orgId,
          accessibleOrgIds: account
            ? accounts.map(({ org }) => org.id)
            : defaults.accessibleOrgIds,
          profileName: account?.member.name ?? defaults.profileName,
          profileEmail: account?.member.email ?? defaults.profileEmail,
          role: account?.member.role ?? defaults.role,
        })
      }}
      onRegister={(name, organizationName, email) => {
        const id = `o${Date.now()}`
        const role: Role = 'Owner'
        signIn(
          {
            orgId: id,
            accessibleOrgIds: [id],
            profileName: name,
            profileEmail: email,
            role,
          },
          [
            ...session.organizations,
            {
              id,
              name: organizationName,
              description: '',
              contracts: [],
              templates: [],
              invitations: [],
              members: [
                { id: 'new-owner', name, email, role, joined: today() },
              ],
            },
          ],
        )
      }}
      onAccept={(orgId, invitationId, name) => {
        const org = session.organizations.find((item) => item.id === orgId)
        const invitation = org?.invitations.find(
          (item) => item.id === invitationId,
        )
        if (
          !org ||
          !invitation ||
          invitation.status !== 'Pending' ||
          invitation.expiry < today() ||
          !name
        )
          return false

        const member = org.members.find(
          (item) => item.email.toLowerCase() === invitation.email.toLowerCase(),
        )
        const soleOwner =
          member?.role === 'Owner' &&
          org.members.filter((item) => item.role === 'Owner').length === 1
        if (soleOwner && invitation.role !== 'Owner') return false

        const members = member
          ? org.members.map((item) =>
              item.id === member.id ? { ...item, role: invitation.role } : item,
            )
          : [
              ...org.members,
              {
                id: `m${Date.now()}`,
                name,
                email: invitation.email,
                role: invitation.role,
                joined: today(),
              },
            ]
        signIn(
          {
            orgId,
            accessibleOrgIds: [orgId],
            profileName: name,
            profileEmail: invitation.email,
            role: invitation.role,
          },
          session.organizations.map((item) =>
            item.id === orgId
              ? {
                  ...item,
                  invitations: item.invitations.map((entry) =>
                    entry.id === invitationId
                      ? { ...entry, status: 'Accepted' }
                      : entry,
                  ),
                  members,
                }
              : item,
          ),
        )
        return true
      }}
    />
  )
}
