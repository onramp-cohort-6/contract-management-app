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
      version: number
      changes: TemplateChanges
    }
  | { type: 'delete'; id: string; version: number }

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
      request(async (api): Promise<TemplateSummary | undefined> => {
        const { organizationId } = scope
        switch (change.type) {
          case 'create':
            return (await api.createTemplate(organizationId, change.changes))
              .template
          case 'edit':
            return (
              await api.updateTemplate(organizationId, change.id, {
                ...change.changes,
                version: change.version,
              })
            ).template
          case 'delete':
            await api.deleteTemplate(organizationId, change.id, change.version)
            return undefined
        }
      }),
    // Apply the confirmed change now because the refresh below can fail.
    onSuccess: async (
      saved: TemplateSummary | undefined,
      change: TemplateChange,
    ) => {
      // An older read must not undo the change.
      await client.cancelQueries({ queryKey })
      client.setQueryData<TemplateSummary[]>(queryKey, (templates) => {
        if (!templates) return undefined
        const changedId = saved?.id ?? (change.type !== 'create' && change.id)
        const others = templates.filter(({ id }) => id !== changedId)
        return saved
          ? [...others, saved].sort((a, b) => a.name.localeCompare(b.name))
          : others
      })
    },
    // A failed response can hide a completed write, so refresh either way. The
    // outcome is reported without waiting because this refresh can also fail.
    onSettled: () => {
      void client.invalidateQueries({ queryKey })
    },
  }
}
