'use client'

import { useRouter } from 'next/navigation'
import { signInDemoMember } from '@/features/workspace/demo-session'
import { acceptWorkspaceInvitation } from '@/features/workspace/workspace-management'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { today } from '@/lib/demo-data'
import { AuthScreen } from './auth-screen'

export function WorkspaceSignIn() {
  const router = useRouter()
  const { session, updateSession, persistSession } = useWorkspace()
  const notify = useNotification()

  return (
    <AuthScreen
      organizations={session.organizations}
      onLogin={(email) => {
        try {
          persistSession((current) => signInDemoMember(current, email))
        } catch (error) {
          return error instanceof Error ? error.message : 'Sign-in failed.'
        }
        router.push('/dashboard')
      }}
      onRegister={(name, organizationName, email) => {
        const id = `o${Date.now()}`
        updateSession((current) => ({
          ...current,
          orgId: id,
          profileName: name,
          profileEmail: email,
          authenticated: true,
          organizations: [
            ...current.organizations,
            {
              id,
              name: organizationName,
              description: '',
              contracts: [],
              templates: [],
              invitations: [],
              members: [
                {
                  id: 'new-owner',
                  name,
                  email,
                  role: 'Owner',
                  joined: today(),
                },
              ],
            },
          ],
        }))
        router.push('/dashboard')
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
