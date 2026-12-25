'use client'

import { useSearchParams } from 'next/navigation'
import type { OrganizationSummary } from '@pactly/contracts'
import { saveOrganizationSettings } from '../organization-settings'
import type { AccountRequest } from '@/features/auth/session-client'
import { roleLabels } from '@/features/workspace/account-roles'
import { SettingsPage } from './settings-page'

export function AccountSettings({
  organization,
  name,
  email,
  request,
  reconcile,
  onSaved,
}: {
  organization: OrganizationSummary
  name: string
  email: string
  request: AccountRequest
  reconcile: () => Promise<void>
  onSaved: (organization: OrganizationSummary) => void
}) {
  const search = useSearchParams()
  return (
    <SettingsPage
      org={{ ...organization, description: organization.description ?? '' }}
      role={roleLabels[organization.role]}
      profileName={name}
      profileEmail={email}
      tab={search.get('tab') === 'personal' ? 'Personal' : 'Organization'}
      onTabChange={(tab) => {
        const next = new URL(window.location.href)
        if (tab === 'Personal') next.searchParams.set('tab', 'personal')
        else next.searchParams.delete('tab')
        window.history.replaceState(null, '', next)
      }}
      onSaveOrganization={(changes) =>
        saveOrganizationSettings(
          organization,
          changes,
          request,
          reconcile,
          onSaved,
        )
      }
    />
  )
}
