import {
  templateFilename,
  type TemplateDetail,
  type TemplateSummary,
} from '@pactly/contracts'
import type { Template } from '@/lib/demo-models'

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
    // Previews and downloads request this version, even after a newer save.
    versionId: latestVersion?.id,
    ...(latestVersion?.sourceType === 'pdf' && {
      documentKey: latestVersion.id,
      fileName: latestVersion.originalFilename ?? undefined,
    }),
  }
}

export function templateDraft({ template, contentText }: TemplateDetail) {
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

// The downloaded type decides the extension, never the stored filename.
export function downloadName(
  template: Pick<Template, 'name' | 'fileName'>,
  type: string,
) {
  return type === 'application/pdf'
    ? templateFilename(template.fileName || template.name, 'pdf')
    : templateFilename(template.name, 'txt')
}

// Loads the latest version after a conflict. The open draft is replaced only
// once that succeeds, so a failure leaves it in place for another attempt.
export async function reloadDraft(
  load: () => Promise<TemplateDetail>,
  isCurrent: () => boolean,
  replace: (draft: ReturnType<typeof templateDraft>) => void,
) {
  const detail = await load()
  // The dialog may have closed or opened another template meanwhile.
  if (isCurrent()) replace(templateDraft(detail))
}
