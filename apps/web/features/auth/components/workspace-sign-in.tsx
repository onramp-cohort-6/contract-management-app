'use client'

import { useRouter } from 'next/navigation'
import {
  findDemoMemberships,
  initialDemoSession,
  type DemoSession,
} from '@/features/workspace/demo-session'
import { acceptWorkspaceInvitation } from '@/features/workspace/workspace-management'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { today } from '@/lib/demo-data'
import type { Role } from '@/lib/demo-models'
import { AuthScreen } from './auth-screen'

export function WorkspaceSignIn() {
  const router = useRouter()
  const { session, updateSession, persistSession } = useWorkspace()
  const notify = useNotification()

  function signIn(
    identity: Pick<
      DemoSession,
      'orgId' | 'profileName' | 'profileEmail' | 'role'
    >,
    organizations = session.organizations,
    accessibleOrgIds = findDemoMemberships(
      organizations,
      identity.profileEmail,
    ).map(({ org }) => org.id),
  ) {
    updateSession((current) => ({
      ...current,
      ...identity,
      organizations,
      accessibleOrgIds,
      authenticated: true,
    }))
    router.push('/dashboard')
  }

  return (
    <AuthScreen
      organizations={session.organizations}
      onLogin={(email) => {
        const accounts = findDemoMemberships(session.organizations, email)
        const account = accounts[0]
        const defaults = initialDemoSession
        signIn(
          {
            orgId: account?.org.id ?? defaults.orgId,
            profileName: account?.member.name ?? defaults.profileName,
            profileEmail: account?.member.email ?? defaults.profileEmail,
            role: account?.member.role ?? defaults.role,
          },
          session.organizations,
          account
            ? accounts.map(({ org }) => org.id)
            : defaults.accessibleOrgIds,
        )
      }}
      onRegister={(name, organizationName, email) => {
        const id = `o${Date.now()}`
        const role: Role = 'Owner'
        signIn(
          {
            orgId: id,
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
        try {
          persistSession((current) =>
            acceptWorkspaceInvitation(current, orgId, invitationId, name),
          )
        } catch (error) {
          notify(
            error instanceof Error
              ? error.message
              : 'The invitation could not be accepted.',
          )
          return false
        }
        router.push('/dashboard')
        return true
      }}
    />
  )
}
