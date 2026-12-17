'use client'

import { useParams, usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { WorkspaceSignIn } from '@/features/auth/components/workspace-sign-in'
import { useNotification, useWorkspace } from '../workspace-provider'
import { WorkspaceShell } from './workspace-shell'

const pages = {
  dashboard: 'Dashboard',
  contracts: 'Contracts',
  templates: 'Templates',
  members: 'Members',
  settings: 'Settings',
} as const
export type WorkspacePage = (typeof pages)[keyof typeof pages]

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { id } = useParams<{ id?: string }>()
  const router = useRouter()
  const notify = useNotification()
  const { ready, session, organization, updateSession, setRole } =
    useWorkspace()
  const {
    authenticated,
    profileEmail,
    profileName,
    role,
    accessibleOrgIds,
    organizations,
  } = session
  const section =
    Object.entries(pages).find(
      ([segment]) => pathname.split('/')[1] === segment,
    )?.[1] ?? 'Dashboard'
  const contract =
    section === 'Contracts'
      ? organization.contracts.find((item) => item.id === id)
      : undefined

  if (ready && !authenticated) return <WorkspaceSignIn />

  return (
    <div className="min-h-dvh">
      <WorkspaceShell
        org={organization}
        workspaces={organizations.filter((item) =>
          accessibleOrgIds.includes(item.id),
        )}
        page={section}
        contract={contract}
        profileName={profileName}
        profileEmail={profileEmail}
        role={role}
        onSwitchOrganization={(next) => {
          if (!ready || !accessibleOrgIds.includes(next.id)) return
          updateSession((current) => ({
            ...current,
            orgId: next.id,
            role:
              next.members.find(
                (item) =>
                  item.email.toLowerCase() ===
                  current.profileEmail.toLowerCase(),
              )?.role ?? 'Viewer',
          }))
          router.push('/dashboard')
        }}
        onSignOut={() => {
          if (ready)
            updateSession((current) => ({ ...current, authenticated: false }))
        }}
        onProfileSettings={() => router.push('/settings?tab=personal')}
        onRoleChange={(next) => {
          if (!ready) return
          setRole(next)
          notify(`Prototype role: ${next}`)
        }}
        notify={notify}
      >
        {children}
      </WorkspaceShell>
    </div>
  )
}
