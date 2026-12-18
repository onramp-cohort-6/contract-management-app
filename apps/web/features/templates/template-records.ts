import type { DemoSession } from '@/features/workspace/demo-session'
import { today, type Template } from '@/lib/demo-data'

export function templateWorkspace(session: DemoSession, orgId: string) {
  if (
    !session.authenticated ||
    session.orgId !== orgId ||
    !session.accessibleOrgIds.includes(orgId)
  )
    return
  return session.organizations.find((org) => org.id === orgId)
}

function writableTemplate(
  session: DemoSession,
  orgId: string,
  id: string,
  original: Template | undefined,
  action: 'edit' | 'delete' = 'edit',
) {
  const workspace = templateWorkspace(session, orgId)
  if (
    !workspace ||
    session.role === 'Viewer' ||
    (action === 'delete' && session.role !== 'Owner')
  ) {
    throw new Error(
      `Your current demo role cannot ${action} templates in this workspace.`,
    )
  }
  const current = workspace.templates.find((template) => template.id === id)
  if (
    original
      ? !current ||
        current.id !== original.id ||
        current.documentKey !== original.documentKey ||
        current.fileName !== original.fileName ||
        current.name !== original.name ||
        current.description !== original.description ||
        current.text !== original.text ||
        current.updated !== original.updated
      : current
  ) {
    throw new Error(
      'This template has changed. Reopen it before making changes.',
    )
  }
  return { workspace, current }
}

export function stageTemplatePdf(
  session: DemoSession,
  orgId: string,
  draftId: string,
  original: Template | undefined,
  key: string,
): DemoSession {
  writableTemplate(session, orgId, draftId, original)
  return {
    ...session,
    pendingPdfDeletes: [...(session.pendingPdfDeletes ?? []), key],
  }
}

export function forgetFailedTemplateStage(
  session: DemoSession,
  orgId: string,
  key: string,
): DemoSession {
  if (
    !templateWorkspace(session, orgId) ||
    !session.pendingPdfDeletes?.includes(key) ||
    session.organizations.some(
      ({ contracts, templates }) =>
        contracts.some((record) => record.documentKey === key) ||
        templates.some((record) => record.documentKey === key),
    )
  )
    return session
  return {
    ...session,
    pendingPdfDeletes: session.pendingPdfDeletes.filter(
      (entry) => entry !== key,
    ),
  }
}

export function saveTemplate(
  session: DemoSession,
  orgId: string,
  draft: Template,
  original?: Template,
): DemoSession {
  const { workspace, current } = writableTemplate(
    session,
    orgId,
    draft.id,
    original,
  )
  const name = draft.name.trim()
  const text = draft.text.trim()
  if (!name || (!text && !draft.documentKey)) {
    throw new Error('Provide a template name and a PDF or reference text.')
  }
  const next = { ...draft, name, text, updated: today() }
  const pending = new Set(session.pendingPdfDeletes)
  if (next.documentKey) pending.delete(next.documentKey)
  if (current?.documentKey && current.documentKey !== next.documentKey)
    pending.add(current.documentKey)
  return {
    ...session,
    pendingPdfDeletes: [...pending],
    organizations: session.organizations.map((org) =>
      org.id === workspace.id
        ? {
            ...org,
            templates: current
              ? org.templates.map((template) =>
                  template.id === next.id ? next : template,
                )
              : [next, ...org.templates],
          }
        : org,
    ),
  }
}

export function removeTemplate(
  session: DemoSession,
  orgId: string,
  original: Template,
): DemoSession {
  const { workspace } = writableTemplate(
    session,
    orgId,
    original.id,
    original,
    'delete',
  )
  const pending = new Set(session.pendingPdfDeletes)
  if (original.documentKey) pending.add(original.documentKey)
  return {
    ...session,
    pendingPdfDeletes: [...pending],
    organizations: session.organizations.map((org) =>
      org.id === workspace.id
        ? {
            ...org,
            templates: org.templates.filter(
              (template) => template.id !== original.id,
            ),
          }
        : org,
    ),
  }
}
