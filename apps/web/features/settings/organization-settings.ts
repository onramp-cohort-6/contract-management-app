import {
  updateOrganizationRequestSchema,
  type OrganizationSummary,
} from '@pactly/contracts'
import { ApiError, errorMessage } from '@/lib/api-client'
import type { AccountRequest } from '@/features/auth/session-client'
export async function saveOrganizationSettings(
  organization: OrganizationSummary,
  changes: { name?: string; description?: string },
  request: AccountRequest,
  reconcile: () => Promise<void>,
  onSaved: (updated: OrganizationSummary) => void,
) {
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
    return cause instanceof ApiError && (!cause.status || cause.status >= 500)
      ? `${message} Check your saved settings before retrying.`
      : message
  }
}
