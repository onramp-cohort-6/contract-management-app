'use client'
import { FieldError, focusFirstInvalid } from '@/components/field-error'

import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { richTextSchema, type RichText } from '@pactly/contracts'
import { AgreementEditor } from './agreement-editor'
import type {
  ContractRecord,
  CreateContractIntent,
  CreateContractRequest,
} from '@pactly/contracts'
import { Modal } from '@/components/modal'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { Button } from '@/components/ui/button'
import { modalBodyClass, modalFooterClass } from '@/components/layout-classes'
import {
  accountFormSchema,
  contractDefaults,
  intentDefaults,
  needsPdfChoice,
  rebaseContractDraft,
} from '../account-form'
import { errorMessage } from '@/lib/api-client'
import { validatePdf } from '@/lib/demo-documents'
import type { AccountRequest } from '@/features/auth/session-client'
import type { ContractScope } from '../account-queries'
import {
  agreementFromPages,
  agreementIssue,
  missingDetails,
} from '../agreement-text'
import { conflictMessage } from '../extract-fields'
import { AccountDocumentCard } from './account-document-card'
import { ContractFormSteps } from './contract-form-steps'
import { PdfPicker } from './pdf-picker'
import { ContractMetadataFields } from './contract-metadata-fields'

export function AccountContractForm({
  scope,
  request,
  uploadPdf,
  initial,
  initialDocument,
  pending,
  recovered,
  onSave,
  onClose,
  error,
  conflict,
  onReload,
  onLoadLatest,
}: {
  scope: ContractScope
  request: AccountRequest
  uploadPdf: (
    file: File,
  ) => Promise<{ uploadId: string; pages: { text: string }[] }>
  initial?: ContractRecord
  initialDocument?: RichText | null
  pending?: CreateContractIntent
  recovered?: CreateContractRequest
  onSave: (values: CreateContractRequest) => Promise<void>
  onClose: () => void
  error?: string
  conflict: boolean
  onReload: () => void
  onLoadLatest?: () => Promise<ContractRecord | undefined>
}) {
  const draft = pending ?? recovered
  const [writing, setWriting] = useState(
    initialDocument !== undefined || Boolean(pending?.document),
  )
  // The saved agreement once it is opened. Null means there is none yet.
  const [savedDocument, setSavedDocument] = useState(initialDocument)
  const [method, setMethod] = useState<'upload' | 'write'>(
    initialDocument !== undefined || pending ? 'write' : 'upload',
  )
  const [textOnly, setTextOnly] = useState(false)
  const [reading, setReading] = useState<string>()
  // Avoids filling details again from text that was already checked.
  const checkedText = useRef<string>(undefined)
  const [documentError, setDocumentError] = useState('')
  const [discard, setDiscard] = useState<'agreement' | 'contract'>()
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const saving = useRef(false)
  const {
    watch,
    getValues,
    setValue,
    reset,
    handleSubmit,
    trigger,
    formState,
  } = useForm({
    resolver: zodResolver(accountFormSchema),
    defaultValues: {
      ...(draft ? intentDefaults(draft) : contractDefaults(initial)),
      document: draft?.document ?? initialDocument ?? undefined,
      documentUploadId: pending?.documentUploadId,
    },
  })
  const { isDirty, isSubmitting, errors, isSubmitted, dirtyFields } = formState
  const document = watch('document')
  const chooseSource = needsPdfChoice(
    recovered,
    watch('documentUploadId'),
    textOnly,
  )
  // A new PDF is a change even if its text matches the saved agreement.
  const agreementChanged =
    document !== undefined &&
    (watch('documentUploadId') !== undefined ||
      JSON.stringify(document) !== JSON.stringify(savedDocument))
  // Agreement text cannot be combined with a newer version, only details can.
  const keepEntries = agreementChanged ? undefined : onLoadLatest
  // Moves the saved values without losing what the user entered.
  const rebase = (
    saved: Parameters<typeof reset>[0] & object,
    values: Parameters<typeof reset>[0] & object,
  ) => {
    reset(saved)
    // Keep the saved values as defaults, so other entries count as unsaved.
    reset(values, { keepDefaultValues: true })
  }
  const openDocument = (saved: RichText | null) => {
    if (document === undefined) {
      setSavedDocument(saved)
      if (saved)
        rebase(
          { ...contractDefaults(initial), document: saved },
          { ...getValues(), document: saved },
        )
    }
    setMethod(saved || document !== undefined ? 'write' : 'upload')
    setNotice('')
    setWriting(true)
  }
  const changeMethod = (next: typeof method) => {
    setMethod(next)
    setDocumentError('')
  }
  async function choosePdf(file?: File) {
    if (!file || reading) return
    const issue = validatePdf(file)
    setDocumentError(issue)
    if (issue) return
    setNotice('')
    setReading(file.name)
    try {
      const { uploadId, pages } = await uploadPdf(file)
      const agreement = agreementFromPages(pages)
      const issue = agreementIssue(agreement)
      if (issue) {
        setDocumentError(issue)
        return
      }
      setTextOnly(false)
      setValue('documentUploadId', uploadId, { shouldDirty: true })
      setValue('document', agreement, { shouldDirty: true })
      setMethod('write')
      setNotice(
        `Text read from ${file.name}. Scanned or image-based content may be missing. Compare the extracted agreement with the original PDF before saving.`,
      )
    } catch (cause) {
      setDocumentError(errorMessage(cause))
    } finally {
      setReading(undefined)
    }
  }
  // Fills empty details from new agreement text and leaves the rest alone.
  // Returns what the user should know about it.
  const fillDetails = () => {
    if (!agreementChanged) return ''
    const { found, conflicts } = missingDetails(
      document,
      getValues(),
      !initial && !recovered && !dirtyFields.currency,
    )
    const text = JSON.stringify(document)
    const keys =
      checkedText.current === text
        ? []
        : (Object.keys(found) as (keyof typeof found)[])
    checkedText.current = text
    for (const key of keys)
      setValue(key, found[key]!, {
        shouldDirty: true,
        shouldValidate: isSubmitted,
      })
    const filled = keys.length
    return [
      filled &&
        `${filled} ${filled === 1 ? 'detail was' : 'details were'} found in the agreement and filled in. Review before you save.`,
      conflictMessage(conflicts, true),
    ]
      .filter(Boolean)
      .join(' ')
  }
  const review = (form: HTMLFormElement) => {
    if (document === undefined) {
      setDocumentError(
        method === 'upload'
          ? 'Choose a PDF, or write or paste the text.'
          : 'Write some agreement text first.',
      )
      focusFirstInvalid(form)
      return
    }
    const draft = richTextSchema.safeParse(document)
    if (!draft.success) {
      setDocumentError(
        draft.error.issues[0]?.message ?? 'Check the agreement text.',
      )
      focusFirstInvalid(form)
      return
    }
    setNotice(pending ? '' : fillDetails())
    setDocumentError('')
    setWriting(false)
  }
  const close = () => {
    if (saving.current) return
    if ((isDirty || recovered) && !pending) setDiscard('contract')
    else onClose()
  }
  // After a conflict, continue from the latest version with these entries.
  async function loadLatest(load: () => Promise<ContractRecord | undefined>) {
    if (!initial || loading) return
    setLoading(true)
    try {
      const latest = await load()
      if (!latest) return
      const { saved, kept, overlapping } = rebaseContractDraft(
        initial,
        getValues(),
        latest,
      )
      setSavedDocument(undefined)
      rebase(
        { ...saved, document: undefined },
        { ...saved, ...kept, document: undefined },
      )
      setNotice(
        overlapping.length
          ? `Latest version loaded. You both changed: ${overlapping.join(', ')}. Your entries are shown and will replace theirs when you save.`
          : 'Latest version loaded. Your changes are kept. Review and save.',
      )
    } finally {
      setLoading(false)
    }
  }
  const useDetailsOnly = () => {
    setValue('document', undefined, { shouldDirty: true })
    setValue('documentUploadId', undefined, { shouldDirty: true })
    setWriting(false)
    setNotice('')
    setDocumentError('')
    setDiscard(undefined)
  }
  if (discard)
    return (
      <ConfirmationDialog
        title={
          discard === 'agreement' ? 'Discard agreement?' : 'Discard changes?'
        }
        description={
          discard === 'agreement'
            ? 'The agreement text will be lost. Your tracking details will be kept.'
            : 'Your unsaved changes will be lost.'
        }
        confirmLabel="Discard changes"
        destructive
        onClose={() => setDiscard(undefined)}
        onConfirm={discard === 'agreement' ? useDetailsOnly : onClose}
      />
    )
  return (
    <Modal
      title={
        writing
          ? pending
            ? 'Review agreement'
            : savedDocument
              ? 'Edit agreement'
              : 'Add agreement'
          : initial
            ? 'Edit contract'
            : 'Add a contract'
      }
      className={
        writing && method === 'write'
          ? 'max-w-[980px] [@media(max-height:500px)]:[&>div:first-child]:py-2 [@media(max-height:360px)]:[&>form]:flex-none'
          : undefined
      }
      description={
        writing
          ? 'Upload a PDF or write the agreement, then review the contract details.'
          : 'Confirm the details used to track this contract.'
      }
      onClose={close}
    >
      <form
        noValidate
        onSubmit={(event) => {
          const form = event.currentTarget
          if (writing) {
            event.preventDefault()
            if (!reading) review(form)
            return
          }
          return handleSubmit(
            async (values) => {
              if (
                saving.current ||
                conflict ||
                needsPdfChoice(recovered, values.documentUploadId, textOnly)
              )
                return
              saving.current = true
              try {
                // An agreement that was only read must not become a new version.
                await onSave(
                  initial && !agreementChanged
                    ? {
                        ...values,
                        document: undefined,
                        documentUploadId: undefined,
                      }
                    : values,
                )
              } finally {
                saving.current = false
              }
            },
            () => focusFirstInvalid(form),
          )(event)
        }}
      >
        <div
          className={writing ? 'flex min-h-0 flex-1 flex-col' : modalBodyClass}
        >
          {pending && (
            <p
              role="status"
              className={
                writing
                  ? 'shrink-0 px-4 py-2 text-sm text-muted-foreground sm:px-5'
                  : 'mb-4 text-sm text-muted-foreground'
              }
            >
              Creation is unconfirmed. Retry the original request to recover the
              contract without creating a duplicate.
            </p>
          )}
          {writing && !pending && (
            <div className="shrink-0 border-b border-border px-4 py-3 sm:px-5">
              <div
                role="group"
                aria-label="How to add the agreement"
                className="grid gap-2 min-[400px]:grid-cols-2"
              >
                {(['upload', 'write'] as const).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    aria-pressed={method === mode}
                    disabled={Boolean(reading)}
                    onClick={() => changeMethod(mode)}
                    className={`rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors ${method === mode ? 'border-primary bg-accent text-primary' : 'border-border hover:bg-muted'}`}
                  >
                    {mode === 'upload' ? 'Upload PDF' : 'Write or paste text'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {writing && method === 'upload' ? (
            <div className={`${modalBodyClass} space-y-4`}>
              <PdfPicker
                fileName={reading}
                error={documentError}
                disabled={Boolean(reading)}
                onChoose={(file) => void choosePdf(file)}
              />
              <p role="status" className="text-[13px] text-muted-foreground">
                {reading
                  ? 'Reading the PDF…'
                  : document
                    ? 'The PDF and its text will replace the current agreement.'
                    : 'Scanned or image-based content may be missing. Review the extracted agreement against the original PDF.'}
              </p>
            </div>
          ) : writing ? (
            <>
              <AgreementEditor
                writing
                content={document}
                onInvalid={pending ? undefined : setDocumentError}
                error={documentError}
                disabled={isSubmitting || Boolean(pending)}
                onChange={
                  pending
                    ? undefined
                    : (value) => {
                        setValue('document', value, { shouldDirty: true })
                        setDocumentError('')
                      }
                }
              />
              {documentError && (
                <div className="shrink-0 px-4 py-2 sm:px-5">
                  <FieldError id="agreement" message={documentError} />
                </div>
              )}
            </>
          ) : (
            <>
              {initial ? (
                <>
                  <ContractFormSteps step="review" />
                  <AccountDocumentCard
                    contract={initial}
                    scope={scope}
                    request={request}
                    changed={agreementChanged}
                    disabled={isSubmitting || loading}
                    onOpen={openDocument}
                  />
                </>
              ) : (
                <Button
                  variant="outline"
                  className="mb-4"
                  disabled={isSubmitting}
                  onClick={() => {
                    setNotice('')
                    setWriting(true)
                  }}
                >
                  {document ? 'Review agreement' : 'Upload or write agreement'}
                </Button>
              )}
              {chooseSource && (
                <div className="mb-4 space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                  <p role="status" className="text-sm">
                    The original PDF is unavailable. Upload a replacement or
                    keep the reviewed text without a PDF.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        changeMethod('upload')
                        setWriting(true)
                      }}
                    >
                      Upload replacement PDF
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setTextOnly(true)}
                    >
                      Continue with text only
                    </Button>
                  </div>
                </div>
              )}
              {recovered && textOnly && document && (
                <p role="status" className="mb-4 text-sm text-muted-foreground">
                  This agreement will be saved without a PDF.
                </p>
              )}
              <ContractMetadataFields
                // The tags input keeps its own text, so remount it per version.
                key={initial?.version}
                account
                contract={watch()}
                errors={errors}
                disabled={isSubmitting || loading || Boolean(pending)}
                onFieldChange={(key, value) => {
                  setValue(key, value, {
                    shouldDirty: true,
                    shouldValidate: isSubmitted,
                  })
                  if (isSubmitted && key === 'effective') void trigger('expiry')
                  if (isSubmitted && key === 'value') void trigger('currency')
                }}
                onCurrencyChange={(currency) =>
                  setValue('currency', currency, {
                    shouldDirty: true,
                    shouldValidate: isSubmitted,
                  })
                }
              />
            </>
          )}
        </div>
        {/* Outside the scrolling fields, so a message is always visible. */}
        {error && (
          <p
            role="alert"
            className={`mx-4 mb-3 shrink-0 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive sm:mx-5 ${writing ? '' : 'mt-3'}`}
          >
            {error}
            {conflict &&
              (keepEntries
                ? ' Your entries will be kept.'
                : ' Reloading discards your unsaved changes.')}
          </p>
        )}
        {notice && !error && (
          <p
            role="status"
            className="mx-4 mt-3 mb-3 shrink-0 rounded-lg border border-border bg-muted/30 p-3 text-sm sm:mx-5"
          >
            {notice}
          </p>
        )}
        <div
          className={
            writing
              ? `${modalFooterClass} [@media(max-height:500px)]:py-2`
              : modalFooterClass
          }
        >
          <Button variant="outline" disabled={isSubmitting} onClick={close}>
            {pending ? 'Close' : 'Cancel'}
          </Button>
          {writing ? (
            <>
              {!pending && !savedDocument && !chooseSource && (
                <Button
                  variant="outline"
                  disabled={Boolean(reading)}
                  onClick={() =>
                    document ? setDiscard('agreement') : useDetailsOnly()
                  }
                >
                  Use details only
                </Button>
              )}
              <Button type="submit" disabled={Boolean(reading)}>
                Review details
              </Button>
            </>
          ) : conflict ? (
            <Button
              disabled={isSubmitting || loading}
              onClick={
                keepEntries ? () => void loadLatest(keepEntries) : onReload
              }
            >
              {keepEntries ? 'Load latest version' : 'Reload latest'}
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={
                isSubmitting || chooseSource || Boolean(initial && !isDirty)
              }
            >
              {isSubmitting
                ? 'Saving…'
                : pending
                  ? 'Retry creation'
                  : initial
                    ? 'Save changes'
                    : 'Confirm & save contract'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
