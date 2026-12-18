'use client'
import {
  modalBodyClass,
  fieldClass,
  modalFooterClass,
  emptyClass,
} from '@/components/layout-classes'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Modal } from '@/components/modal'
import { PactlySelect } from '@/components/pactly-select'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { contractHref } from '@/features/contracts/contract-routes'
import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { today } from '@/lib/demo-data'
import { downloadDocument, getPdf } from '@/lib/demo-documents'
import type { Template } from '@/lib/demo-models'
import {
  forgetFailedTemplateStage,
  removeTemplate,
  saveTemplate,
  stageTemplatePdf,
  templateWorkspace,
} from '../template-records'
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
            template: {
              id: `t${Date.now()}`,
              name: '',
              description: '',
              text: '',
              updated: today(),
            },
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
          onStagePdf={(id) => {
            const key = crypto.randomUUID()
            persistSession((current) =>
              stageTemplatePdf(current, workspace.id, id, dialog.original, key),
            )
            return key
          }}
          onFailedPdf={(key) => {
            void getPdf(key)
              .then((pdf) => {
                // A rejected upload can leave a marker even when no blob was written.
                if (!pdf)
                  persistSession((current) =>
                    forgetFailedTemplateStage(current, workspace.id, key),
                  )
              })
              .catch(() => {
                // Keep the marker if the storage check or the session write fails.
              })
          }}
          onSave={(template) => {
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

function TemplateComparisonDialog({
  template,
  contracts,
  onClose,
  onSelect,
}: {
  template: Template
  contracts: { id: string; title: string; counterparty: string }[]
  onClose: () => void
  onSelect: (id: string) => void
}) {
  const [target, setTarget] = useState('')
  return (
    <Modal
      title="Compare with a contract"
      description={`Choose a contract to compare with ${template.name}.`}
      onClose={onClose}
    >
      <div className={`${modalBodyClass}`}>
        <div className={`${fieldClass}`}>
          <Label htmlFor="choose-contract">Contract</Label>
          <PactlySelect
            id="choose-contract"
            value={target}
            disabled={!contracts.length}
            onValueChange={setTarget}
            items={[
              { value: '', label: 'Select a contract' },
              ...contracts.map((contract) => ({
                value: contract.id,
                label: `${contract.title} — ${contract.counterparty}`,
              })),
            ]}
          />
          {!contracts.length && (
            <p className="text-xs text-muted-foreground">
              No contracts are available in this workspace.
            </p>
          )}
        </div>
      </div>
      <div className={`${modalFooterClass}`}>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!contracts.some((contract) => contract.id === target)}
          onClick={() => onSelect(target)}
        >
          Open comparison
        </Button>
      </div>
    </Modal>
  )
}
