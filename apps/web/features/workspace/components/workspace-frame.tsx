'use client'

import { useParams, usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { LoadingHeading, LoadingLayout } from '@/components/loading-layout'
import { Skeleton } from '@/components/ui/skeleton'
import { WorkspaceSignIn } from '@/features/auth/components/workspace-sign-in'
import { activeWorkspaceContract } from '@/features/contracts/contract-save'
import { useNotification, useWorkspace } from '../workspace-provider'
import { permittedRolePreviews } from '../demo-session'
import { WorkspaceShell } from './workspace-shell'

const pages = {
  dashboard: 'Dashboard',
  contracts: 'Contracts',
  templates: 'Templates',
  members: 'Members',
  settings: 'Settings',
} as const
export type WorkspacePage = (typeof pages)[keyof typeof pages]

export function WorkspacePending() {
  return (
    <main className="mx-auto min-h-dvh max-w-[1560px] px-[clamp(18px,3vw,40px)] pt-8">
      <LoadingLayout label="Restoring workspace">
        <LoadingHeading />
        <Skeleton className="h-48 w-full" />
      </LoadingLayout>
    </main>
  )
}

export function workspacePage(pathname: string): WorkspacePage {
  return (
    Object.entries(pages).find(
      ([segment]) => pathname.split('/')[1] === segment,
    )?.[1] ?? 'Dashboard'
  )
}

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { id } = useParams<{ id?: string }>()
  const router = useRouter()
  const notify = useNotification()
  const {
    ready,
    session,
    organization,
    updateSession,
    previewRole,
    setRolePreview,
  } = useWorkspace()
  if (!ready) return <WorkspacePending />
  if (!session.authenticated) return <WorkspaceSignIn />

  const { profileEmail, profileName, role, accessibleOrgIds, organizations } =
    session
  const section = workspacePage(pathname)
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
        role={previewRole}
        roleOptions={permittedRolePreviews(role)}
        onSwitchOrganization={(next) => {
          if (!accessibleOrgIds.includes(next.id)) return
          updateSession((current) =>
            current.accessibleOrgIds.includes(next.id)
              ? { ...current, orgId: next.id }
              : current,
          )
          router.push('/dashboard')
        }}
        onSignOut={() => {
          updateSession((current) => ({ ...current, authenticated: false }))
        }}
        onProfileSettings={() => router.push('/settings?tab=personal')}
        onRoleChange={(next) => {
          setRolePreview(next)
          notify(`Role preview: ${next}`)
        }}
        notify={notify}
        modeLink={{
          href: '/dashboard?mode=account',
          label: 'Use account workspace',
        }}
      >
        {children}
      </WorkspaceShell>
    </div>
  )
}
