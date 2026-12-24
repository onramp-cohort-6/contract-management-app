'use client'

import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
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
  pending,
  onSave,
  onClose,
  error,
  conflict,
  onReload,
}: {
  initial?: ContractRecord
  pending?: CreateContractIntent
  onSave: (values: CreateContractRequest) => Promise<void>
  onClose: () => void
  error?: string
  conflict: boolean
  onReload: () => void
}) {
  const [discard, setDiscard] = useState(false)
  const saving = useRef(false)
  const { watch, setValue, handleSubmit, formState } = useForm({
    resolver: zodResolver(accountFormSchema),
    defaultValues: pending
      ? intentDefaults(pending)
      : contractDefaults(initial),
  })
  const { isDirty, isSubmitting, errors, isSubmitted } = formState
  const close = () => {
    if (saving.current) return
    if (isDirty && !pending) setDiscard(true)
    else onClose()
  }
  if (discard)
    return (
      <ConfirmationDialog
        title="Discard changes?"
        description="Your unsaved changes will be lost."
        confirmLabel="Discard changes"
        destructive
        onClose={() => setDiscard(false)}
        onConfirm={onClose}
      />
    )
  return (
    <Modal
      title={initial ? 'Edit contract' : 'Add a contract'}
      description="Enter contract details manually. Documents and AI are unavailable in account workspaces."
      onClose={close}
    >
      <form
        noValidate
        onSubmit={handleSubmit(async (values) => {
          if (saving.current || conflict) return
          saving.current = true
          try {
            await onSave(values)
          } finally {
            saving.current = false
          }
        })}
      >
        <div className={modalBodyClass}>
          {pending && (
            <p role="status" className="mb-4 text-sm text-muted-foreground">
              Creation is unconfirmed. Retry the original request to recover the
              contract without creating a duplicate.
            </p>
          )}
          <ContractMetadataFields
            account
            contract={watch()}
            errors={errors}
            disabled={isSubmitting || Boolean(pending)}
            onFieldChange={(key, value) =>
              setValue(key, value, {
                shouldDirty: true,
                shouldValidate: isSubmitted,
              })
            }
            onCurrencyChange={(currency) =>
              setValue('currency', currency, {
                shouldDirty: true,
                shouldValidate: isSubmitted,
              })
            }
          />
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
            >
              {error}
              {conflict && ' Reloading discards your unsaved changes.'}
            </p>
          )}
        </div>
        <div className={modalFooterClass}>
          <Button variant="outline" disabled={isSubmitting} onClick={close}>
            {pending ? 'Close' : 'Cancel'}
          </Button>
          {conflict ? (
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
