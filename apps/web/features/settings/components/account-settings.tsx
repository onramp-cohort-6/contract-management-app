'use client'

import { useSearchParams } from 'next/navigation'
import {
  updateOrganizationRequestSchema,
  type OrganizationSummary,
} from '@pactly/contracts'
import { ApiError, errorMessage } from '@/lib/api-client'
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
      onSaveOrganization={async (changes) => {
        const parsed = updateOrganizationRequestSchema.safeParse({
          ...changes,
          ...(changes.description !== undefined && {
            description: changes.description.trim() || null,
          }),
        })
        if (!parsed.success)
          return parsed.error.issues[0]?.message ?? 'Check your settings.'
        try {
          const { organization: updated } = await request((api) =>
            api.updateOrganization(organization.id, parsed.data),
          )
          onSaved(updated)
        } catch (cause) {
          if (
            cause instanceof ApiError &&
            [401, 403, 404].includes(cause.status ?? 0)
          )
            await reconcile()
          const message = errorMessage(cause)
          return cause instanceof ApiError &&
            (!cause.status || cause.status >= 500)
            ? `${message} Check your saved settings before retrying.`
            : message
        }
      }}
    />
  )
}
