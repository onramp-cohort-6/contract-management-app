'use client'
import {
  FieldError,
  fieldErrorProps,
  focusFirstInvalid,
} from '@/components/field-error'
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
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { templateFileError, templateFormSchema } from '../template-form'
import type { Template } from '@/lib/demo-models'
import { ApiError } from '@/lib/api-client'

export function TemplateDialog({
  template,
  account = false,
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
  const [reloading, setReloading] = useState(false)
  const [preview, setPreview] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const savingRef = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const {
    register,
    watch,
    setValue,
    trigger,
    handleSubmit,
    setError,
    clearErrors,
    formState,
  } = useForm({
    resolver: zodResolver(
      templateFormSchema(account, Boolean(template.documentKey)),
    ),
    defaultValues: {
      name: template.name,
      description: template.description,
      text: template.text,
      file: undefined,
    },
  })
  const { errors, isSubmitting: saving, isDirty, isSubmitted } = formState
  const file = watch('file')
  const error = errors.root?.message

  function selectFile(chosen?: File) {
    const issue = chosen && templateFileError(chosen, account)
    if (!chosen || issue) {
      if (fileInput.current) fileInput.current.value = ''
    }
    setValue('file', issue ? undefined : chosen, { shouldDirty: true })
    if (isSubmitted) void trigger('text')
    if (issue) setError('file', { message: issue })
    else clearErrors('file')
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (viewing || savingRef.current || reloading || conflict) return
    const form = event.currentTarget
    savingRef.current = true
    try {
      await handleSubmit(
        async ({ file, ...values }) => {
          setConflict(false)
          try {
            await onSave(
              { ...template, ...values },
              file,
              () => form.isConnected,
            )
          } catch (e) {
            if (!form.isConnected) return
            setConflict(e instanceof ApiError && e.status === 409)
            setError('root', {
              message:
                e instanceof Error ? e.message : 'Could not save template.',
            })
          }
        },
        () => focusFirstInvalid(form),
      )(event)
    } finally {
      savingRef.current = false
    }
  }
  async function reload() {
    if (!onReload) return
    clearErrors('root')
    setReloading(true)
    try {
      await onReload()
    } catch (e) {
      setError('root', {
        message: `${e instanceof Error ? e.message : 'Could not load the latest version.'} Your unsaved changes are still here.`,
      })
    } finally {
      setReloading(false)
    }
  }
  async function download() {
    if (!onDownload) return
    clearErrors('root')
    setDownloading(true)
    try {
      await onDownload(template)
    } catch (e) {
      setError('root', {
        message: e instanceof Error ? e.message : 'Download failed',
      })
    } finally {
      setDownloading(false)
    }
  }
  const accountTextHelp = viewing
    ? 'Comparison is not available in account workspaces yet.'
    : file
      ? 'The selected PDF will be saved instead of this text.'
      : template.documentKey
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
      <form noValidate onSubmit={submit}>
        <div className={`${modalBodyClass}`}>
          <fieldset
            disabled={saving || reloading}
            className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 [&>*]:min-w-0"
          >
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="template-name">Template name</Label>
              <Input
                {...fieldErrorProps('template-name', errors.name?.message)}
                id="template-name"
                {...register('name')}

                readOnly={viewing}
                required={!viewing}
                maxLength={account ? 250 : undefined}
              />
              <FieldError id="template-name" message={errors.name?.message} />
            </div>
            <div className={`${fieldClass} col-span-full`}>
              <Label htmlFor="template-description">Description</Label>
              <Input
                {...fieldErrorProps(
                  'template-description',
                  errors.description?.message,
                )}
                id="template-description"
                {...register('description')}

                readOnly={viewing}
                maxLength={account ? 2000 : undefined}
              />
              <FieldError
                id="template-description"
                message={errors.description?.message}
              />
            </div>
            {!viewing && (
              <div className={`${fieldClass} col-span-full`}>
                <Label htmlFor="template-file">Reference PDF (optional)</Label>
                <input
                  ref={fileInput}
                  {...fieldErrorProps('template-file', errors.file?.message)}
                  id="template-file"

                  type="file"
                  className="h-auto min-h-10 w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground transition-colors aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/15 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:font-medium file:text-primary"
                  accept="application/pdf,.pdf"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0]
                    if (!chosen) return
                    selectFile(chosen)
                  }}
                />
                <FieldError id="template-file" message={errors.file?.message} />
                <small>
                  {file?.name ||
                    template.fileName ||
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
                      selectFile()
                      fileInput.current?.focus()
                    }}
                  >
                    Remove selected PDF
                  </Button>
                )}
              </div>
            )}
            {viewing && template.documentKey && (
              <div className={`${fieldClass} col-span-full`}>
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                  <FileText size={18} className="text-primary" />
                  <span className="min-w-0 flex-1 break-words text-sm">
                    {template.fileName || 'Template PDF'}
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
                    documentKey={template.documentKey}
                    title={template.name}
                    {...(loadPdf && {
                      load: loadPdf,
                      unavailable:
                        'The PDF could not be loaded. Hide the preview and try again.',
                    })}
                  />
                )}
              </div>
            )}
            {!(account && viewing && template.documentKey) && (
              <div className={`${fieldClass} col-span-full`}>
                <Label htmlFor="template-text">Reference text</Label>
                <Textarea
                  className="min-h-[150px]"
                  {...fieldErrorProps(
                    'template-text',
                    errors.text?.message,
                    'template-text-help',
                  )}
                  id="template-text"
                  {...register('text')}

                  readOnly={viewing}
                  disabled={account && Boolean(file)}

                  placeholder="Paste the reference agreement text..."
                />
                <FieldError id="template-text" message={errors.text?.message} />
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
            <p
              role="alert"
              className="mt-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive"
            >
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
              {isDirty && <span>This discards your unsaved changes.</span>}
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
                downloading || (!template.documentKey && !template.text.trim())
              }
              onClick={() => void download()}
            >
              <Download size={15} />{' '}
              {template.documentKey ? 'Download PDF' : 'Download text'}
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
              disabled={saving || reloading || conflict}
            >
              {saving ? 'Saving…' : 'Save template'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
