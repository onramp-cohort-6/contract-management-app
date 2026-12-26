import type { TemplateDetail, TemplateSummary } from '@pactly/contracts'
import { ApiError, errorMessage } from '@/lib/api-client'
import type { Template } from '@/lib/demo-models'

export type TemplateLibrary = { templates?: TemplateSummary[]; error: string }

export function lostAccess(cause: unknown) {
  return (
    cause instanceof ApiError && [401, 403, 404].includes(cause.status ?? 0)
  )
}

// Keep the loaded list after a temporary failure. Clearing it would close an
// open dialog and discard its draft. Lost access must still hide the list.
export function failedRefresh(
  current: TemplateLibrary,
  cause: unknown,
): TemplateLibrary {
  return {
    templates: lostAccess(cause) ? undefined : current.templates,
    error: errorMessage(cause),
  }
}

// Adapts an API template to the shared library and dialog. PDF versions use
// their version ID as the document key, and `updated` keeps the exact API
// timestamp because updates send it back to detect conflicts.
export function templateRow({
  id,
  name,
  description,
  updatedAt,
  latestVersion,
}: TemplateSummary) {
  return {
    id,
    name,
    description: description ?? '',
    updated: updatedAt,
    ...(latestVersion?.sourceType === 'pdf' && {
      documentKey: latestVersion.id,
      fileName: latestVersion.originalFilename ?? undefined,
    }),
  }
}

export function templateDraft({
  template,
  contentText,
}: TemplateDetail): Template {
  return { ...templateRow(template), text: contentText ?? '' }
}

// A version holds either a PDF or text. Unchanged text is left out so that
// editing other details never replaces the document.
export function templateChanges(
  draft: Template,
  file?: File,
  original?: Template,
) {
  return {
    name: draft.name,
    description: draft.description,
    ...(file
      ? { file }
      : draft.text &&
        draft.text !== original?.text && { contentText: draft.text }),
  }
}

// Another member may have replaced the document since the list was loaded, so
// the downloaded type decides the extension.
export function downloadName(
  template: Pick<Template, 'name' | 'fileName'>,
  type: string,
) {
  return type === 'application/pdf'
    ? template.fileName || `${template.name}.pdf`
    : `${template.name}.txt`
}
