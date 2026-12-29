'use client'

import { useSearchParams } from 'next/navigation'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import type { DemoSession } from '@/features/workspace/demo-session'
import {
  managedWorkspace,
  profileEmailConflict,
  saveOrganizationSettings,
  saveProfileSettings,
} from '@/features/workspace/workspace-management'
import { SettingsPage } from './settings-page'
import { SettingsSkeleton } from './settings-skeleton'

export function SettingsView() {
  const params = useSearchParams()
  const { ready, session, organization, persistSession, previewRole } =
    useWorkspace()
  const notify = useNotification()

  if (!ready) return <SettingsSkeleton />
  const workspace = managedWorkspace(session, organization.id)
  if (!workspace)
    return <p role="status">Settings are unavailable in this workspace.</p>

  function save(update: (current: DemoSession) => DemoSession) {
    try {
      persistSession(update)
      notify('Settings saved')
    } catch (error) {
      return error instanceof Error
        ? error.message
        : 'Settings could not be saved.'
    }
  }

  return (
    <SettingsPage
      org={workspace}
      role={previewRole}
      profileName={session.profileName}
      profileEmail={session.profileEmail}
      tab={params.get('tab') === 'personal' ? 'Personal' : 'Organization'}
      onTabChange={(tab) => {
        const next = new URL(window.location.href)
        if (tab === 'Personal') next.searchParams.set('tab', 'personal')
        else next.searchParams.delete('tab')
        window.history.replaceState(null, '', next)
      }}
      onSaveOrganization={(changes) =>
        save((current) =>
          saveOrganizationSettings(
            current,
            workspace.id,
            changes.name ?? workspace.name,
            changes.description ?? workspace.description,
          ),
        )
      }
      profileEmailConflict={(email) => profileEmailConflict(session, email)}
      onSaveProfile={(name, email) =>
        save((current) =>
          saveProfileSettings(
            current,
            workspace.id,
            session.profileEmail,
            name,
            email,
          ),
        )
      }
    />
  )
}
