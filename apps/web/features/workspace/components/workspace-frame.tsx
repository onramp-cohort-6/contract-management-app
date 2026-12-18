'use client'

import { useParams, usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { LoadingHeading, LoadingLayout } from '@/components/loading-layout'
import { Skeleton } from '@/components/ui/skeleton'
import { WorkspaceSignIn } from '@/features/auth/components/workspace-sign-in'
import { activeWorkspaceContract } from '@/features/contracts/contract-save'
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
  if (!ready) {
    return (
      <main className="mx-auto min-h-dvh max-w-[1560px] px-[clamp(18px,3vw,40px)] pt-8">
        <LoadingLayout label="Restoring workspace">
          <LoadingHeading />
          <Skeleton className="h-48 w-full" />
        </LoadingLayout>
      </main>
    )
  }
  if (!session.authenticated) return <WorkspaceSignIn />

  const { profileEmail, profileName, role, accessibleOrgIds, organizations } =
    session
  const section =
    Object.entries(pages).find(
      ([segment]) => pathname.split('/')[1] === segment,
    )?.[1] ?? 'Dashboard'
  const contract =
    section === 'Contracts' && id
      ? activeWorkspaceContract(session, id)
      : undefined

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
          if (!accessibleOrgIds.includes(next.id)) return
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
          updateSession((current) => ({ ...current, authenticated: false }))
        }}
        onProfileSettings={() => router.push('/settings?tab=personal')}
        onRoleChange={(next) => {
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
