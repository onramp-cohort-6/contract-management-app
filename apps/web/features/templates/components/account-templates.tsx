'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage } from '@/lib/api-client'
import { emptyTemplate, type Template } from '@/lib/demo-data'
import { saveFile } from '@/lib/save-file'
import type { AccountRequest } from '@/features/auth/session-client'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { modalBodyClass } from '@/components/layout-classes'
import { Modal } from '@/components/modal'
import {
  downloadName,
  failedRefresh,
  lostAccess,
  templateChanges,
  templateDraft,
  templateRow,
  type TemplateLibrary,
} from '../account-template'
import { TemplateDialog } from './template-dialog'
import { TemplatesPage } from './templates-page'
import { TemplatesSkeleton } from './templates-skeleton'

type Row = ReturnType<typeof templateRow>
type Dialog =
  | { type: 'create' }
  | { type: 'loading'; name: string }
  | { type: 'view' | 'edit'; template: Template }
  | { type: 'delete'; template: Row }

export function AccountTemplates({
  organizationId,
  canEdit,
  owner,
  request,
  reconcile,
}: {
  organizationId: string
  canEdit: boolean
  owner: boolean
  request: AccountRequest
  reconcile: () => Promise<void>
}) {
  const [library, setLibrary] = useState<TemplateLibrary>({ error: '' })
  const { templates, error: loadError } = library
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const generation = useRef(0)
  const opening = useRef(0)

  const refresh = useCallback(async () => {
    const version = ++generation.current
    try {
      const result = await request((api) => api.templates(organizationId))
      if (generation.current !== version) return
      setLibrary({ templates: result.templates, error: '' })
    } catch (cause) {
      if (generation.current !== version) return
      setLibrary((current) => failedRefresh(current, cause))
      if (lostAccess(cause)) await reconcile()
    }
  }, [organizationId, reconcile, request])

  useEffect(() => {
    void refresh()
    return () => {
      generation.current++
    }
  }, [refresh])

  function show(next: Dialog | null) {
    opening.current++
    setDialog(next)
  }
  const close = () => show(null)

  function report(message: { error?: string; notice?: string }) {
    setError(message.error ?? '')
    setNotice(message.notice ?? '')
  }

  // The role or the template may have changed, so reload both.
  async function fail(cause: unknown) {
    report({ error: errorMessage(cause) })
    if (lostAccess(cause)) await reconcile()
    await refresh()
  }

  async function open(type: 'view' | 'edit', { id, name }: Row) {
    report({})
    show({ type: 'loading', name })
    const version = opening.current
    try {
      const detail = await request((api) => api.template(organizationId, id))
      if (opening.current === version)
        show({ type, template: templateDraft(detail) })
    } catch (cause) {
      if (opening.current !== version) return
      close()
      await fail(cause)
    }
  }

  async function save(draft: Template, file?: File, original?: Template) {
    const changes = templateChanges(draft, file, original)
    try {
      await request((api) =>
        original
          ? api.updateTemplate(organizationId, original.id, {
              ...changes,
              expectedUpdatedAt: original.updated,
            })
          : api.createTemplate(organizationId, changes),
      )
    } catch (cause) {
      if (lostAccess(cause)) {
        close()
        await fail(cause)
        return
      }
      void refresh()
      // The API may have saved the template before the response was lost.
      if (cause instanceof ApiError && (!cause.status || cause.status >= 500))
        throw new ApiError(
          `${cause.message} Check the template library before retrying.`,
          cause.status,
        )
      throw cause
    }
    close()
    report({ notice: 'Template saved' })
    await refresh()
  }

  async function download(template: Row) {
    const file = await request((api) =>
      api.downloadTemplate(organizationId, template.id),
    )
    saveFile(file, downloadName(template, file.type))
  }

  async function remove(id: string) {
    close()
    report({ notice: 'Deleting template…' })
    try {
      await request((api) => api.deleteTemplate(organizationId, id))
      setLibrary((current) => ({
        ...current,
        templates: current.templates?.filter((item) => item.id !== id),
      }))
      report({ notice: 'Template deleted' })
      await refresh()
    } catch (cause) {
      await fail(cause)
    }
  }

  if (!templates)
    return loadError ? (
      <div className="space-y-3">
        <h1>Templates</h1>
        <p role="alert">{loadError}</p>
        {error && error !== loadError && <p role="alert">{error}</p>}
        <Button
          onClick={() => {
            report({})
            setLibrary({ error: '' })
            void refresh()
          }}
        >
          Retry
        </Button>
      </div>
    ) : (
      <TemplatesSkeleton />
    )

  return (
    <>
      <TemplatesPage
        templates={templates.map(templateRow)}
        canEdit={canEdit}
        owner={owner}
        search={search}
        onSearch={setSearch}
        onAdd={() => {
          report({})
          show({ type: 'create' })
        }}
        onView={(template) => void open('view', template)}
        onEdit={(template) => void open('edit', template)}
        onDelete={(template) => show({ type: 'delete', template })}
        onDownload={(template) => {
          report({ notice: 'Preparing download…' })
          void download(template).then(
            () => report({ notice: 'Template downloaded' }),
            fail,
          )
        }}
        message={
          <>
            {(notice || (error && error !== loadError)) && (
              <p
                role={error ? 'alert' : 'status'}
                className={`mb-3 rounded-lg border px-3 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere] ${
                  error
                    ? 'border-destructive/20 bg-destructive/5 text-destructive'
                    : 'border-border bg-card text-muted-foreground'
                }`}
              >
                {error || notice}
              </p>
            )}
            {loadError && (
              <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive">
                <p role="alert" className="min-w-0 [overflow-wrap:anywhere]">
                  {loadError} This list may be out of date.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refresh()}
                >
                  Retry
                </Button>
              </div>
            )}
          </>
        }
      />
      {dialog?.type === 'loading' && (
        <Modal title={dialog.name} onClose={close}>
          <div
            role="status"
            aria-label="Loading template"
            className={modalBodyClass}
          >
            <Skeleton aria-hidden="true" className="h-64 w-full" />
          </div>
        </Modal>
      )}
      {dialog?.type === 'view' && (
        <TemplateDialog
          account
          viewing
          template={dialog.template}
          onClose={close}
          onDownload={download}
          loadPdf={() =>
            request((api) =>
              api.downloadTemplate(organizationId, dialog.template.id),
            )
          }
        />
      )}
      {dialog?.type === 'create' && canEdit && (
        <TemplateDialog
          account
          template={emptyTemplate()}
          existing={false}
          onClose={close}
          onSave={(draft, file) => save(draft, file)}
        />
      )}
      {dialog?.type === 'edit' && canEdit && (
        <TemplateDialog
          account
          template={dialog.template}
          existing
          onClose={close}
          onSave={(draft, file) => save(draft, file, dialog.template)}
          onReload={() => void open('edit', dialog.template)}
        />
      )}
      {dialog?.type === 'delete' && owner && (
        <ConfirmationDialog
          title="Delete template?"
          description="This action removes the template from this workspace."
          confirmLabel="Delete template"
          destructive
          onClose={close}
          onConfirm={() => void remove(dialog.template.id)}
        >
          Delete {dialog.template.name} from the template library?
        </ConfirmationDialog>
      )}
    </>
  )
}
