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
} from '../account-form'
import { ContractMetadataFields } from './contract-metadata-fields'

export function AccountContractForm({
  initial,
  initialDocument,
  pending,
  onSave,
  onClose,
  error,
  conflict,
  onReload,
}: {
  initial?: ContractRecord
  initialDocument?: RichText | null
  pending?: CreateContractIntent
  onSave: (values: CreateContractRequest) => Promise<void>
  onClose: () => void
  error?: string
  conflict: boolean
  onReload: () => void
}) {
  const [writing, setWriting] = useState(
    initialDocument !== undefined || Boolean(pending?.document),
  )
  const [documentError, setDocumentError] = useState('')
  const [discard, setDiscard] = useState<'agreement' | 'contract'>()
  const saving = useRef(false)
  const { watch, setValue, handleSubmit, trigger, formState } = useForm({
    resolver: zodResolver(accountFormSchema),
    defaultValues: {
      ...(pending ? intentDefaults(pending) : contractDefaults(initial)),
      document: pending?.document ?? initialDocument ?? undefined,
    },
  })
  const { isDirty, isSubmitting, errors, isSubmitted } = formState
  const document = watch('document')
  const review = (form: HTMLFormElement) => {
    if (document === undefined) {
      setDocumentError('Write some agreement text first.')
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
    setDocumentError('')
    setWriting(false)
  }
  const close = () => {
    if (saving.current) return
    if (isDirty && !pending) setDiscard('contract')
    else onClose()
  }
  const useDetailsOnly = () => {
    setValue('document', undefined, { shouldDirty: true })
    setWriting(false)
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
            : initialDocument
              ? 'Edit agreement'
              : 'Write agreement'
          : initial
            ? 'Edit contract'
            : 'Add a contract'
      }
      className={
        writing
          ? 'max-w-[980px] [@media(max-height:500px)]:[&>div:first-child]:py-2 [@media(max-height:360px)]:[&>form]:flex-none'
          : undefined
      }
      description={
        writing
          ? 'Write the agreement, then review the contract details.'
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
            review(form)
            return
          }
          return handleSubmit(
            async (values) => {
              if (saving.current || conflict) return
              saving.current = true
              try {
                await onSave(values)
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
          {writing ? (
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
              {(!initial || initialDocument !== undefined) && (
                <Button
                  variant="outline"
                  className="mb-4"
                  disabled={isSubmitting}
                  onClick={() => setWriting(true)}
                >
                  {document ? 'Review agreement' : 'Write agreement'}
                </Button>
              )}
              <ContractMetadataFields
                account
                contract={watch()}
                errors={errors}
                disabled={isSubmitting || Boolean(pending)}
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
          {error && (
            <p
              role="alert"
              className={`rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive ${writing ? 'mx-4 mb-3 shrink-0 sm:mx-5' : 'mt-4'}`}
            >
              {error}
              {conflict && ' Reloading discards your unsaved changes.'}
            </p>
          )}
        </div>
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
              {!initial && !pending && (
                <Button
                  variant="outline"
                  onClick={() =>
                    document ? setDiscard('agreement') : useDetailsOnly()
                  }
                >
                  Use details only
                </Button>
              )}
              <Button type="submit">Review details</Button>
            </>
          ) : conflict ? (
            <Button disabled={isSubmitting} onClick={onReload}>
              Reload latest
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={isSubmitting || Boolean(initial && !isDirty)}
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
