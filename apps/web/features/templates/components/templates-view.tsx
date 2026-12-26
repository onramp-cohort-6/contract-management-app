'use client'
import { emptyClass } from '@/components/layout-classes'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card } from '@/components/ui/card'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { contractHref } from '@/features/contracts/contract-routes'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { emptyTemplate } from '@/lib/demo-data'
import { downloadDocument, getPdf, savePdf } from '@/lib/demo-documents'
import type { Template } from '@/lib/demo-models'
import {
  forgetFailedTemplateStage,
  removeTemplate,
  saveTemplate,
  stageTemplatePdf,
  templateWorkspace,
} from '../template-records'
import { TemplateComparisonDialog } from './template-comparison-dialog'
import { TemplateDialog } from './template-dialog'
import { TemplatesPage } from './templates-page'
import { TemplatesSkeleton } from './templates-skeleton'

export function TemplatesView() {
  const router = useRouter()
  const notify = useNotification()
  const { ready, organization, canEdit, owner, session, persistSession } =
    useWorkspace()
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<
    | { type: 'edit'; template: Template; original?: Template }
    | { type: 'view' | 'compare'; id: string }
    | { type: 'delete'; original: Template }
    | null
  >(null)
  const close = () => setDialog(null)
  const workspace = templateWorkspace(session, organization.id)

  function download(id: string) {
    const template = workspace?.templates.find((item) => item.id === id)
    if (!template) {
      notify('This template is unavailable in the current workspace.')
      return
    }
    void downloadDocument(template, template.name)
      .then(() =>
        notify(
          template.documentKey
            ? 'Template PDF downloaded'
            : 'Template text downloaded',
        ),
      )
      .catch((error) =>
        notify(error instanceof Error ? error.message : 'Download failed'),
      )
  }

  function stagePdf(id: string, original?: Template) {
    const key = crypto.randomUUID()
    persistSession((current) =>
      stageTemplatePdf(current, organization.id, id, original, key),
    )
    return key
  }

  function forgetFailedPdf(key: string) {
    void getPdf(key)
      .then((pdf) => {
        // A rejected upload can leave a marker even when no blob was written.
        if (!pdf)
          persistSession((current) =>
            forgetFailedTemplateStage(current, organization.id, key),
          )
      })
      .catch(() => {
        // Keep the marker if the storage check or the session write fails.
      })
  }

  if (!ready) return <TemplatesSkeleton />
  if (!workspace) {
    return (
      <Card>
        <div className={emptyClass}>
          <p>Templates are unavailable in this workspace.</p>
        </div>
      </Card>
    )
  }
  const selected =
    dialog?.type === 'view' || dialog?.type === 'compare'
      ? workspace.templates.find((template) => template.id === dialog.id)
      : undefined

  return (
    <>
      <TemplatesPage
        templates={workspace.templates}
        canEdit={canEdit}
        owner={owner}
        search={search}
        onSearch={setSearch}
        onAdd={() => {
          if (!canEdit) return
          setDialog({
            type: 'edit',
            template: emptyTemplate(),
          })
        }}
        onView={(template) => setDialog({ type: 'view', id: template.id })}
        onEdit={(template) => {
          if (canEdit) setDialog({ type: 'edit', template, original: template })
        }}
        onCompare={(template) => {
          if (canEdit && template.text.trim())
            setDialog({ type: 'compare', id: template.id })
        }}
        onDelete={(template) => {
          if (owner) setDialog({ type: 'delete', original: template })
        }}
        onDownload={(template) => download(template.id)}
      />
      {dialog?.type === 'view' && selected && (
        <TemplateDialog
          key={`view-${selected.id}-${selected.documentKey ?? ''}`}
          template={selected}
          viewing
          onClose={close}
          onDownload={(template) => download(template.id)}
        />
      )}
      {dialog?.type === 'edit' && canEdit && (
        <TemplateDialog
          key={`edit-${dialog.template.id}`}
          template={dialog.template}
          existing={Boolean(dialog.original)}
          onClose={close}
          onSave={async (draft, file, isOpen) => {
            let documentKey = draft.documentKey
            if (file) {
              const stagedKey = stagePdf(draft.id, dialog.original)
              try {
                documentKey = await savePdf(file, stagedKey)
              } catch (error) {
                forgetFailedPdf(stagedKey)
                throw error
              }
            }
            if (!isOpen()) return
            const template = {
              ...draft,
              documentKey,
              fileName: file?.name || draft.fileName,
            }
            persistSession((current) =>
              saveTemplate(current, workspace.id, template, dialog.original),
            )
            close()
            notify('Template saved')
          }}
        />
      )}
      {dialog?.type === 'delete' && owner && (
        <ConfirmationDialog
          title="Delete template?"
          description="This action removes the template from this demo workspace."
          confirmLabel="Delete template"
          destructive
          onClose={close}
          onConfirm={() => {
            try {
              persistSession((current) =>
                removeTemplate(current, workspace.id, dialog.original),
              )
              close()
              notify('Template deleted')
            } catch (error) {
              notify(
                error instanceof Error
                  ? error.message
                  : 'The template could not be deleted.',
              )
            }
          }}
        >
          Delete {dialog.original.name} from the template library?
        </ConfirmationDialog>
      )}
      {dialog?.type === 'compare' && canEdit && selected?.text.trim() && (
        <TemplateComparisonDialog
          template={selected}
          contracts={workspace.contracts}
          onClose={close}
          onSelect={(id) => {
            if (!workspace.contracts.some((contract) => contract.id === id))
              return
            close()
            router.push(contractHref({ id, template: selected.id }))
          }}
        />
      )}
    </>
  )
}
