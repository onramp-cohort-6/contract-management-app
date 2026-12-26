import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { TemplateSummary } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { needsAccessRefresh } from '@/features/members/member-queries'
import type { WorkspaceScope } from '@/features/workspace/workspace-scope'
import type { TemplateChanges } from '@/lib/api/templates'

export const templateListKey = (scope: WorkspaceScope) =>
  ['templates', scope] as const

export function templateListOptions(
  scope: WorkspaceScope,
  request: AccountRequest,
) {
  return queryOptions({
    queryKey: templateListKey(scope),
    networkMode: 'always',
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      request(async (api) => {
        signal.throwIfAborted()
        const { templates } = await api.templates(scope.organizationId)
        signal.throwIfAborted()
        return templates
      }),
  })
}

// Keep the loaded list after a temporary failure. Clearing it would close an
// open dialog and discard its draft. Lost access must still hide the list.
export function visibleTemplates(query: {
  data: TemplateSummary[] | undefined
  error: unknown
}) {
  return needsAccessRefresh(query.error) ? undefined : query.data
}

export type TemplateChange =
  | { type: 'create'; changes: TemplateChanges }
  | {
      type: 'edit'
      id: string
      expectedUpdatedAt: string
      changes: TemplateChanges
    }
  | { type: 'delete'; id: string }

export function templateMutation(
  scope: WorkspaceScope,
  request: AccountRequest,
  client: QueryClient,
) {
  const queryKey = templateListKey(scope)
  return {
    retry: false,
    // Fail while offline instead of pausing with the dialog locked.
    networkMode: 'always' as const,
    mutationFn: (change: TemplateChange) =>
      request(async (api) => {
        const { organizationId } = scope
        switch (change.type) {
          case 'create':
            await api.createTemplate(organizationId, change.changes)
            break
          case 'edit':
            await api.updateTemplate(organizationId, change.id, {
              ...change.changes,
              expectedUpdatedAt: change.expectedUpdatedAt,
            })
            break
          case 'delete':
            await api.deleteTemplate(organizationId, change.id)
            break
        }
      }),
    onSuccess: async (_: void, change: TemplateChange) => {
      if (change.type !== 'delete') return
      // An older read must not restore the deleted row.
      await client.cancelQueries({ queryKey })
      client.setQueryData<TemplateSummary[]>(queryKey, (templates) =>
        templates?.filter(({ id }) => id !== change.id),
      )
    },
    // A failed response can hide a completed write, so refresh either way. The
    // outcome is reported without waiting because this refresh can also fail.
    onSettled: () => {
      void client.invalidateQueries({ queryKey })
    },
  }
}
