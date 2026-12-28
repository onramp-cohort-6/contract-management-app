'use client'
import {
  modalBodyClass,
  fieldClass,
  modalFooterClass,
} from '@/components/layout-classes'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useRef, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { Modal } from '@/components/modal'
import { PdfPreview } from '@/components/pdf-preview'
import { validatePdf } from '@/lib/demo-documents'
import type { Template } from '@/lib/demo-data'
import { ApiError } from '@/lib/api-client'

const missingTemplateDetails =
  'Provide a template name and a PDF or reference text.'

export function TemplateDialog({
  template,
  account,
  viewing,
  existing,
  onClose,
  onDownload,
  loadPdf,
  onSave,
  onReload,
}: {
  template: Template
  // Account versions hold either a PDF or text, never both.
  account?: boolean
  onClose: () => void
} & (
  | {
      viewing: true
      onDownload: (t: Template) => void | Promise<void>
      loadPdf?: () => Promise<Blob>
      existing?: never
      onSave?: never
      onReload?: never
    }
  | {
      viewing?: false
      existing: boolean
      onSave: (
        t: Template,
        file: File | undefined,
        isOpen: () => boolean,
      ) => void | Promise<void>
      onReload?: () => Promise<void>
      onDownload?: never
      loadPdf?: never
    }
)) {
  const [draft, setDraft] = useState(template),
    [file, setFile] = useState<File>(),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false),
    [reloading, setReloading] = useState(false),
    [preview, setPreview] = useState(false),
    [conflict, setConflict] = useState(false),
    [downloading, setDownloading] = useState(false)
  const savingRef = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  function changeField(field: 'name' | 'description' | 'text', value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
    if (field !== 'description') {
      setError((current) => (current === missingTemplateDetails ? '' : current))
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (viewing || savingRef.current) return
    if (
      !draft.name.trim() ||
      (!draft.text.trim() && !file && !draft.documentKey)
    ) {
      setError(missingTemplateDetails)
      return
    }
    if (account && !file && draft.text.trim().length > 200_000) {
      setError('Reference text can be up to 200,000 characters.')
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    setConflict(false)
    try {
      await onSave(
        { ...draft, name: draft.name.trim(), text: draft.text.trim() },
        file,
        () => form.isConnected,
      )
    } catch (e) {
      if (!form.isConnected) return
      setConflict(e instanceof ApiError && e.status === 409)
      setError(e instanceof Error ? e.message : 'Could not save template.')
    } finally {
      savingRef.current = false
      if (form.isConnected) setSaving(false)
    }
  }
  async function reload() {
    if (!onReload) return
    setError('')
    setReloading(true)
    try {
      await onReload()
    } catch (e) {
      setError(
        `${e instanceof Error ? e.message : 'Could not load the latest version.'} Your unsaved changes are still here.`,
      )
    } finally {
      setReloading(false)
    }
  }
  async function download() {
    if (!onDownload) return
    setError('')
    setDownloading(true)
    try {
      await onDownload(draft)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed')
    } finally {
      setDownloading(false)
    }
  }
  const accountTextHelp = viewing
    ? 'Comparison is not available in account workspaces yet.'
    : file
      ? 'The selected PDF will be saved instead of this text.'
      : draft.documentKey
        ? 'Paste text to replace the current PDF.'
        : 'Paste text here or choose a PDF above.'
  return (
    <Modal
      title={
        viewing ? template.name : existing ? 'Edit template' : 'Add template'
      }
      description="Reference agreements used to compare against actual contracts."
      onClose={() => {
        if (!savingRef.current) onClose()
      }}
    >
      <form onSubmit={submit}>
        <div className={`${modalBodyClass}`}>
          <fieldset
            disabled={saving || reloading}
            className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 [&>*]:min-w-0"
          >
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="template-name">Template name</Label>
              <Input
                id="template-name"
                value={draft.name}
                readOnly={viewing}
                required={!viewing}
                maxLength={account ? 250 : undefined}
                onChange={(e) => changeField('name', e.target.value)}
              />
            </div>
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="template-description">Description</Label>
              <Input
                id="template-description"
                value={draft.description}
                readOnly={viewing}
                maxLength={account ? 2000 : undefined}
                onChange={(e) => changeField('description', e.target.value)}
              />
            </div>
            {!viewing && (
              <div className={`${fieldClass} col-span-full`}>
                <Label htmlFor="template-file">Reference PDF (optional)</Label>
                <input
                  ref={fileInput}
                  id="template-file"
                  type="file"
                  className="h-auto min-h-10 w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/15 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:font-medium file:text-primary"
                  accept="application/pdf,.pdf"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0]
                    if (!chosen) return
                    const issue = validatePdf(chosen)
                    if (issue) {
                      setFile(undefined)
                      e.target.value = ''
                      setError(issue)
                      return
                    }
                    setFile(chosen)
                    setError('')
                  }}
                />
                <small>
                  {file?.name ||
                    draft.fileName ||
                    (account
                      ? 'PDFs up to 20 MB.'
                      : 'Sample PDFs up to 20 MB. Stored locally in this prototype.')}
                </small>
                {account && file && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="justify-self-start"
                    onClick={() => {
                      setFile(undefined)
                      if (fileInput.current) fileInput.current.value = ''
                      fileInput.current?.focus()
                    }}
                  >
                    Remove selected PDF
                  </Button>
                )}
              </div>
            )}
            {viewing && draft.documentKey && (
              <div className={`${fieldClass} col-span-full`}>
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                  <FileText size={18} className="text-primary" />
                  <span className="min-w-0 flex-1 break-words text-sm">
                    {draft.fileName || 'Template PDF'}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPreview((v) => !v)}
                  >
                    {preview ? 'Hide preview' : 'Preview PDF'}
                  </Button>
                </div>
                {preview && (
                  <PdfPreview
                    documentKey={draft.documentKey}
                    title={draft.name}
                    {...(loadPdf && {
                      load: loadPdf,
                      unavailable:
                        'The PDF could not be loaded. Hide the preview and try again.',
                    })}
                  />
                )}
              </div>
            )}
            {!(account && viewing && draft.documentKey) && (
              <div className={`${fieldClass} col-span-full`}>
                <Label htmlFor="template-text">Reference text</Label>
                <Textarea
                  className="min-h-[150px]"
                  id="template-text"
                  value={draft.text}
                  readOnly={viewing}
                  disabled={account && Boolean(file)}
                  onChange={(e) => changeField('text', e.target.value)}
                  aria-describedby="template-text-help"
                  placeholder="Paste the reference agreement text..."
                />
                <small id="template-text-help">
                  {account
                    ? accountTextHelp
                    : viewing
                      ? 'Comparison uses the available reference text.'
                      : 'For this prototype, paste the PDF text to enable comparison. Automatic PDF parsing is not connected yet.'}
                </small>
              </div>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {error}
            </p>
          )}
          {conflict && onReload && (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || reloading}
                onClick={() => void reload()}
              >
                {reloading ? 'Loading…' : 'Load latest version'}
              </Button>
              <span>This discards your unsaved changes.</span>
            </div>
          )}
        </div>
        <div className={`${modalFooterClass}`}>
          {viewing && (
            <Button
              type="button"
              variant="outline"
              size="default"
              disabled={
                downloading || (!draft.documentKey && !draft.text.trim())
              }
              onClick={() => void download()}
            >
              <Download size={15} />{' '}
              {draft.documentKey ? 'Download PDF' : 'Download text'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="default"
            disabled={saving}
            onClick={onClose}
          >
            {viewing ? 'Close' : 'Cancel'}
          </Button>
          {!viewing && (
            <Button
              variant="default"
              size="default"
              type="submit"
              disabled={saving || reloading}
            >
              {saving ? 'Saving…' : 'Save template'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
