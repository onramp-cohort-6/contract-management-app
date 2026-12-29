'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, errorMessage } from '@/lib/api-client'
import { emptyTemplate } from '@/lib/demo-data'
import type { Template } from '@/lib/demo-models'
import { saveFile } from '@/lib/save-file'
import type { AccountRequest } from '@/features/auth/session-client'
import { needsAccessRefresh } from '@/features/members/member-queries'
import type { WorkspaceScope } from '@/features/workspace/workspace-scope'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { modalBodyClass } from '@/components/layout-classes'
import { Modal } from '@/components/modal'
import {
  downloadName,
  reloadDraft,
  templateChanges,
  templateDraft,
  templateRow,
} from '../account-template'
import {
  templateListOptions,
  templateMutation,
  visibleTemplates,
} from '../account-queries'
import { TemplateDialog } from './template-dialog'
import { TemplatesPage } from './templates-page'
import { TemplatesSkeleton } from './templates-skeleton'

type Row = ReturnType<typeof templateRow>
type Draft = ReturnType<typeof templateDraft>
type Dialog =
  | { type: 'create' }
  | { type: 'loading'; name: string }
  | { type: 'view' | 'edit'; template: Draft }
  | { type: 'delete'; template: Row }

export function AccountTemplates({
  scope,
  canEdit,
  owner,
  request,
  reconcile,
}: {
  scope: WorkspaceScope
  canEdit: boolean
  owner: boolean
  request: AccountRequest
  reconcile: () => Promise<void>
}) {
  const { organizationId } = scope
  const list = useQuery(templateListOptions(scope, request))
  const mutation = useMutation(
    templateMutation(scope, request, useQueryClient()),
  )
  const templates = visibleTemplates(list)
  const loadError =
    list.error && !list.isFetching ? errorMessage(list.error) : ''
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const opening = useRef(0)

  const accessError = needsAccessRefresh(list.error) ? list.error : null
  const handled = useRef<unknown>(null)
  useEffect(() => {
    if (accessError && handled.current !== accessError) void reconcile()
    handled.current = accessError
  }, [accessError, reconcile])

  function show(next: Dialog | null) {
    opening.current++
    setDialog(next)
  }
  const close = () => show(null)

  function report(message: { error?: string; notice?: string }) {
    setError(message.error ?? '')
    setNotice(message.notice ?? '')
  }

  // The role or the template may have changed.
  async function fail(cause: unknown) {
    report({ error: errorMessage(cause) })
    if (needsAccessRefresh(cause)) await reconcile()
  }

  async function failRead(cause: unknown) {
    void list.refetch()
    await fail(cause)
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
      await failRead(cause)
    }
  }

  // The dialog stays open with its draft and reports a failure itself.
  async function reload(id: string) {
    const version = opening.current
    try {
      await reloadDraft(
        () => request((api) => api.template(organizationId, id)),
        () => opening.current === version,
        (template) => show({ type: 'edit', template }),
      )
    } catch (cause) {
      // Refreshing the list also detects lost access.
      void list.refetch()
      throw cause
    }
  }

  async function save(draft: Template, file?: File, original?: Draft) {
    const changes = templateChanges(draft, file, original)
    try {
      await mutation.mutateAsync(
        original
          ? {
              type: 'edit',
              id: original.id,
              version: original.version,
              changes,
            }
          : { type: 'create', changes },
      )
    } catch (cause) {
      if (needsAccessRefresh(cause)) {
        close()
        await fail(cause)
        return
      }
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
  }

  const loadFile = ({ id, versionId }: Row) =>
    request((api) => api.downloadTemplate(organizationId, id, versionId))

  async function download(template: Row) {
    const file = await loadFile(template)
    saveFile(file, downloadName(template, file.type))
  }

  async function remove({ id, version }: Row) {
    close()
    report({ notice: 'Deleting template…' })
    try {
      await mutation.mutateAsync({ type: 'delete', id, version })
      report({ notice: 'Template deleted' })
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
            void list.refetch()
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
            failRead,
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
                  onClick={() => void list.refetch()}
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
          onDownload={() => download(dialog.template)}
          loadPdf={() => loadFile(dialog.template)}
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
          // A reloaded version starts a new draft.
          key={dialog.template.version}
          account
          template={dialog.template}
          existing
          onClose={close}
          onSave={(draft, file) => save(draft, file, dialog.template)}
          onReload={() => reload(dialog.template.id)}
        />
      )}
      {dialog?.type === 'delete' && owner && (
        <ConfirmationDialog
          title="Delete template?"
          description="This action removes the template from this workspace."
          confirmLabel="Delete template"
          destructive
          onClose={close}
          onConfirm={() => void remove(dialog.template)}
        >
          Delete {dialog.template.name} from the template library?
        </ConfirmationDialog>
      )}
    </>
  )
}
