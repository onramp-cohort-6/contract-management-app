'use client'
import { focusFirstInvalid } from '@/components/field-error'
import { modalBodyClass, modalFooterClass } from '@/components/layout-classes'
import { Button } from '@/components/ui/button'
import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { type Contract, emptyContract } from '@/lib/demo-data'
import { savePdf, validatePdf } from '@/lib/demo-documents'
import { useWorkspace } from '@/features/workspace/workspace-provider'
import {
  extractFields,
  EXTRACTABLE_FIELDS,
  SAMPLE_TEXT,
  type ExtractedFields,
} from '@/features/contracts/extract-fields'
import { Modal } from '@/components/modal'
import {
  assertDemoContractAccess,
  saveContractDocument,
  type ContractDraft,
} from '../contract-save'
import {
  ContractDocumentStep,
  type DocumentMethod,
} from './contract-document-step'
import { ContractMetadataFields } from './contract-metadata-fields'
export function ContractForm({
  initial: initialContract,
  onClose,
  onSave,
}: {
  initial?: Contract
  onClose: () => void
  onSave: (c: ContractDraft) => void | Promise<void>
}) {
  const { organization, persistSession } = useWorkspace()
  const [initial] = useState(initialContract)
  const [c, setC] = useState<Contract>(() =>
    initial ? { ...initial } : emptyContract(),
  )
  const [step, setStep] = useState<'document' | 'review'>(
    initial ? 'review' : 'document',
  )
  const [method, setMethod] = useState<DocumentMethod>(
    initial?.fileName
      ? 'upload'
      : initial?.text
        ? 'paste'
        : initial
          ? 'manual'
          : 'upload',
  )
  const [file, setFile] = useState<File | undefined>()
  const [text, setText] = useState(initial?.text || '')
  const [extracted, setExtracted] = useState<ExtractedFields>({})
  const [currencyEdited, setCurrencyEdited] = useState(false)
  const [sourceError, setSourceError] = useState('')
  const [attempted, setAttempted] = useState(false)
  const errors = {
    title: !c.title.trim() ? { message: 'Enter a contract title.' } : undefined,
    counterparty: !c.counterparty.trim()
      ? { message: 'Enter a counterparty.' }
      : undefined,
    expiry:
      c.expiry && c.effective && c.expiry < c.effective
        ? {
            message: 'Expiry date must not be earlier than the effective date.',
          }
        : undefined,
  }
  const [error, setError] = useState(''),
    [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const set = <Key extends keyof Contract>(key: Key, value: Contract[Key]) => {
    if (!savingRef.current) setC((v) => ({ ...v, [key]: value }))
  }
  const chooseFile = (f?: File) => {
    if (!f) return
    const issue = validatePdf(f)
    if (issue) {
      setSourceError(issue)
      return
    }
    setSourceError('')
    setFile(f)
    setText('')
    setExtracted({})
  }
  const changeMethod = (next: typeof method) => {
    setMethod(next)
    setSourceError('')
  }
  const review = (form: HTMLFormElement) => {
    if (method === 'upload' && !file && !initial?.fileName) {
      setSourceError('Choose a PDF, paste text, or continue with manual entry.')
      focusFirstInvalid(form)
      return
    }
    if (method === 'paste' && !text.trim()) {
      setSourceError('Paste the contract text first.')
      focusFirstInvalid(form)
      return
    }
    const values = method === 'manual' ? {} : extractFields(text)
    setExtracted(values)
    // Fill only missing fields. A deliberate review never silently replaces edited metadata.
    setC((current) => {
      const next = { ...current }
      for (const key of EXTRACTABLE_FIELDS) {
        const value = values[key]
        const useExtractedCurrency =
          key === 'currency' && !currencyEdited && !current.value && !initial
        if (value && (!current[key] || useExtractedCurrency)) next[key] = value
      }
      return next
    })
    setSourceError('')
    setAttempted(false)
    setStep('review')
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (savingRef.current) return
    if (step === 'document') {
      review(form)
      return
    }
    if (Object.values(errors).some(Boolean)) {
      setAttempted(true)
      focusFirstInvalid(form)
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const keepPdf = method === 'upload',
        nextText = method === 'manual' ? '' : text.trim(),
        fileName = keepPdf ? file?.name || initial?.fileName : undefined
      const changed =
        Boolean(file && keepPdf) ||
        nextText !== (initial?.text || '') ||
        fileName !== initial?.fileName
      const hasDocument = Boolean(nextText)
      await saveContractDocument(
        keepPdf ? file : undefined,
        async (uploadedKey) => {
          if (!form.isConnected) return
          await onSave({
            ...c,
            originalDocument: initial && {
              documentKey: initial.documentKey,
              documentVersion: initial.documentVersion,
            },
            title: c.title.trim(),
            counterparty: c.counterparty.trim(),
            text: nextText,
            fileName,
            documentKey: keepPdf
              ? (uploadedKey ?? initial?.documentKey)
              : undefined,
            processing: changed
              ? hasDocument
                ? 'Processing'
                : 'Pending'
              : c.processing,
            summaryGenerated: changed ? false : c.summaryGenerated,
            documentVersion: changed
              ? (c.documentVersion || 0) + 1
              : c.documentVersion,
          })
        },
        {
          stage: () => {
            const key = crypto.randomUUID()
            // Keep the key even if the blob is written but the contract save fails.
            persistSession((current) => {
              assertDemoContractAccess(current, organization.id, 'edit')
              return {
                ...current,
                pendingPdfDeletes: [...(current.pendingPdfDeletes ?? []), key],
              }
            })
            return key
          },
          save: savePdf,
        },
      )
    } catch (e) {
      if (!form.isConnected) return
      setError(
        e instanceof Error
          ? e.message
          : 'The PDF could not be stored in this browser.',
      )
    } finally {
      savingRef.current = false
      if (form.isConnected) setSaving(false)
    }
  }
  return (
    <Modal
      title={initial ? 'Edit contract' : 'Add a contract'}
      description="Review the document and confirm the details used to manage it."
      onClose={() => {
        if (!savingRef.current) onClose()
      }}
    >
      <form noValidate onSubmit={submit}>
        <div className={`${modalBodyClass}`}>
          <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span
              className={`rounded-full px-3 py-1.5 ${step === 'document' ? 'bg-accent text-primary' : 'bg-muted text-muted-foreground'}`}
            >
              1 · Document
            </span>
            <ArrowRight size={13} className="text-muted-foreground" />
            <span
              className={`rounded-full px-3 py-1.5 ${step === 'review' ? 'bg-accent text-primary' : 'bg-muted text-muted-foreground'}`}
            >
              2 · Review details
            </span>
          </div>
          {step === 'document' ? (
            <ContractDocumentStep
              method={method}
              changeMethod={changeMethod}
              fileName={file?.name ?? initial?.fileName}
              chooseFile={chooseFile}
              text={text}
              error={sourceError}
              onTextChange={(text) => {
                setText(text)
                if (method === 'paste' && text.trim()) setSourceError('')
              }}
              onUseSample={() => {
                setMethod('paste')
                setText(SAMPLE_TEXT)
                setFile(undefined)
                setSourceError('')
              }}
            />
          ) : (
            <>
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 p-4">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">
                    {(method === 'upload'
                      ? file?.name || initial?.fileName
                      : undefined) ||
                      (method === 'paste'
                        ? 'Pasted contract text'
                        : 'Manual entry')}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {Object.keys(extracted).length
                      ? `${Object.keys(extracted).length} recognizable fields found. Review and confirm the prefilled values; missing fields remain editable.`
                      : 'Review or enter contract details. No values have been invented from the document.'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setStep('document')}
                >
                  <ArrowLeft size={14} /> Document
                </Button>
              </div>
              <ContractMetadataFields
                contract={c}
                errors={attempted ? errors : undefined}
                disabled={saving}
                onFieldChange={set}
                onCurrencyChange={(currency) => {
                  if (savingRef.current) return
                  setCurrencyEdited(true)
                  set('currency', currency)
                }}
              />
            </>
          )}
          {error && (
            <p
              className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive"
              role="alert"
            >
              {error}
            </p>
          )}
        </div>
        <div className={`${modalFooterClass}`}>
          <Button
            type="button"
            variant="outline"
            size="default"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            variant="default"
            size="default"
            type="submit"
            disabled={saving}
          >
            {saving
              ? 'Saving…'
              : step === 'document'
                ? 'Review details'
                : initial
                  ? 'Save changes'
                  : 'Confirm & save contract'}
            {step === 'document' && <ArrowRight size={15} />}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
