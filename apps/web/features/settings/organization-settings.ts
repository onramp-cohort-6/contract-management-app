import {
  updateOrganizationRequestSchema,
  type OrganizationSummary,
} from '@pactly/contracts'
import { ApiError, errorMessage } from '@/lib/api-client'
import type { AccountRequest } from '@/features/auth/session-client'
import type { OrganizationDraft } from './organization-draft'

export function organizationSettingsMutation(
  organization: OrganizationSummary,
  isCurrent: () => boolean,
  isAccountCurrent: () => boolean,
  request: AccountRequest,
  reconcile: () => Promise<void>,
  onSaved: (updated: OrganizationSummary) => void,
) {
  return {
    retry: false,
    networkMode: 'always' as const,
    mutationFn: async (changes: OrganizationDraft) => {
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
        // The session owner checks the revision and updates only the originating ID.
        onSaved(updated)
        if (!isCurrent())
          return 'The workspace changed. Check your saved settings before retrying.'
      } catch (cause) {
        if (
          isAccountCurrent() &&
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
    },
  }
}
