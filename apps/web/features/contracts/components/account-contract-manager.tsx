'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearchParams } from 'next/navigation'
import type {
  ContractRecord,
  RichText,
  ContractSummary,
  CreateContractIntent,
  CreateContractRequest,
  MembershipRole,
} from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { ApiError, errorMessage } from '@/lib/api-client'
import { ConfirmationDialog } from '@/components/confirmation-dialog'
import { readContractQuery } from '../contract-query'
import { contractHref } from '../contract-routes'
import {
  contractKeys,
  detailOptions,
  loadContractForEdit,
  refreshContracts,
  type ContractScope,
} from '../account-queries'
import {
  changeFailureMessage,
  pendingCreation,
  restoreExpiredUpload,
  saveContract,
  type ContractChange,
} from '../account-mutations'
import type { ContractActions } from '../account-actions'
import { AccountContractForm } from './account-contract-form'
import { AccountContracts } from './account-contracts'
import { AccountContractView } from './account-contract-view'

type Dialog =
  | {
      type: 'create'
      pending?: CreateContractIntent
      recovered?: CreateContractRequest
    }
  | { type: 'edit'; original: ContractRecord; document?: RichText | null }
  | Extract<ContractChange, { type: 'status' | 'delete' }>

export function AccountContractManager({
  scope,
  role,
  request,
  reconcile,
  contractId,
  intentKey,
}: {
  scope: ContractScope
  role: MembershipRole
  request: AccountRequest
  reconcile: () => Promise<void>
  contractId?: string
  intentKey: string
}) {
  const client = useQueryClient()
  const router = useRouter()
  const query = readContractQuery(useSearchParams())
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflict, setConflict] = useState(false)
  const [opening, setOpening] = useState(false)
  const editRequest = useRef<Promise<ContractRecord> | null>(null)
  const active = useRef(false)
  const busy = useRef(false)
  const canEdit = role !== 'viewer'
  const owner = role === 'owner'
  const mutation = useMutation({
    mutationFn: (change: ContractChange) =>
      saveContract(request, scope.organizationId, intentKey, change),
  })
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  function show(next: Dialog | null) {
    editRequest.current = null
    setOpening(false)
    setError('')
    setNotice('')
    setConflict(false)
    setDialog(next)
  }
  function open(id?: string) {
    router.push(
      contractHref({ id, query, organizationId: scope.organizationId }),
    )
  }
  function failed(cause: unknown, message = errorMessage(cause)) {
    if (!active.current) return
    setError(message)
    if (
      cause instanceof ApiError &&
      cause.code === 'contract_version_conflict'
    ) {
      setConflict(true)
      setError(
        'This contract changed since you opened it. Load the latest version before trying again.',
      )
    }
    if (
      cause instanceof ApiError &&
      [401, 403, 404].includes(cause.status ?? 0)
    ) {
      void reconcile()
      if (cause.status === 404) {
        void client.invalidateQueries({ queryKey: contractKeys(scope).lists })
        if (contractId)
          void client.invalidateQueries({
            queryKey: contractKeys(scope).detail(contractId),
          })
      }
    }
  }
  async function edit(record: Pick<ContractSummary, 'id'> | ContractRecord) {
    if (busy.current) return
    if ('history' in record) {
      show({ type: 'edit', original: record })
      return
    }
    setOpening(true)
    const pending = client.fetchQuery(detailOptions(scope, request, record.id))
    editRequest.current = pending
    const isCurrent = () => active.current && editRequest.current === pending
    try {
      const original = await loadContractForEdit(pending, isCurrent)
      if (original && isCurrent()) show({ type: 'edit', original })
    } catch (cause) {
      if (isCurrent()) failed(cause)
    } finally {
      if (isCurrent()) {
        editRequest.current = null
        setOpening(false)
      }
    }
  }
  async function submit(change: ContractChange) {
    if (busy.current || conflict) return
    busy.current = true
    setError('')
    try {
      const saved = await mutation.mutateAsync(change)
      if (!active.current) return
      show(null)
      void refreshContracts(client, scope, saved.id, saved.contract)
      if (change.type === 'delete') {
        if (contractId) open()
        else setNotice(`Deleted “${change.original.title}”.`)
      } else if (!contractId) open(saved.id)
    } catch (cause) {
      if (!active.current) return
      if (change.type === 'create') {
        try {
          const pending = pendingCreation(intentKey)
          if (
            !pending ||
            !change.pending ||
            pending.requestId === change.pending.requestId
          )
            setDialog({
              type: 'create',
              pending,
              recovered: restoreExpiredUpload(change, cause, pending),
            })
        } catch {
          setError('The stored creation request could not be read.')
          return
        }
      }
      failed(cause, changeFailureMessage(change.type, cause))
    } finally {
      busy.current = false
    }
  }
  const actions: ContractActions = {
    add: canEdit
      ? () => {
          try {
            show({ type: 'create', pending: pendingCreation(intentKey) })
          } catch {
            setError('The stored creation request could not be read.')
          }
        }
      : undefined,
    edit: canEdit ? edit : undefined,
    editDocument: canEdit
      ? (original, document) => show({ type: 'edit', original, document })
      : undefined,
    remove: owner
      ? (original) => show({ type: 'delete', original })
      : undefined,
    status: canEdit
      ? (original, status) => show({ type: 'status', original, status })
      : undefined,
  }
  const reload = () => {
    if (!dialog || dialog.type === 'create') return
    const keys = contractKeys(scope)
    void client.invalidateQueries({ queryKey: keys.detail(dialog.original.id) })
    void client.invalidateQueries({
      queryKey: keys.document(dialog.original.id),
    })
    void client.invalidateQueries({ queryKey: keys.lists })
    show(null)
  }
  // Moves an open edit to the latest version. The form keeps the user's entries.
  async function loadLatest(id: string) {
    const pending = client.fetchQuery({
      ...detailOptions(scope, request, id),
      staleTime: 0,
    })
    editRequest.current = pending
    const isCurrent = () => active.current && editRequest.current === pending
    try {
      const original = await loadContractForEdit(pending, isCurrent)
      if (!original || !isCurrent()) return undefined
      show({ type: 'edit', original })
      void client.invalidateQueries({
        queryKey: contractKeys(scope).document(id),
      })
      return original
    } catch (cause) {
      if (isCurrent()) failed(cause)
      return undefined
    }
  }
  async function uploadPdf(file: File) {
    try {
      return await request((api) =>
        api.uploadContractPdf(scope.organizationId, file),
      )
    } catch (cause) {
      if (
        active.current &&
        cause instanceof ApiError &&
        [401, 403, 404].includes(cause.status ?? 0)
      )
        void reconcile()
      throw cause
    }
  }
  const props = { scope, request, reconcile, actions }
  const close = () => show(null)
  const deleting = dialog?.type === 'delete'
  const visible = canEdit && (!deleting || owner)
  return (
    <>
      {opening && <p role="status">Loading contract…</p>}
      {error && !dialog && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {contractId ? (
        <AccountContractView {...props} contractId={contractId} />
      ) : (
        <AccountContracts {...props} />
      )}
      {visible && (dialog?.type === 'create' || dialog?.type === 'edit') && (
        <AccountContractForm
          key={
            dialog.type === 'create'
              ? dialog.pending?.requestId
              : dialog.original.id
          }
          scope={scope}
          request={request}
          uploadPdf={uploadPdf}
          initialDocument={dialog.type === 'edit' ? dialog.document : undefined}
          initial={dialog.type === 'edit' ? dialog.original : undefined}
          recovered={dialog.type === 'create' ? dialog.recovered : undefined}
          pending={dialog.type === 'create' ? dialog.pending : undefined}
          onClose={close}
          error={error}
          conflict={conflict}
          onReload={reload}
          onLoadLatest={
            dialog.type === 'edit'
              ? () => loadLatest(dialog.original.id)
              : undefined
          }
          onSave={(values) =>
            submit(
              dialog.type === 'edit'
                ? { ...dialog, values }
                : { type: 'create', values, pending: dialog.pending },
            )
          }
        />
      )}
      {visible && (dialog?.type === 'delete' || dialog?.type === 'status') && (
        <ConfirmationDialog
          title={
            deleting
              ? 'Delete contract?'
              : dialog.status === 'active'
                ? 'Activate contract?'
                : 'Terminate contract?'
          }
          description={
            deleting
              ? 'This removes the contract for everyone in this workspace.'
              : 'This change will be recorded in the contract history.'
          }
          confirmLabel={
            conflict
              ? 'Reload latest'
              : deleting
                ? mutation.isPending
                  ? 'Deleting…'
                  : 'Delete contract'
                : 'Confirm change'
          }
          destructive={deleting}
          busy={mutation.isPending}
          onClose={close}
          onConfirm={() => (conflict ? reload() : void submit(dialog))}
        >
          {error ? (
            <span role="alert">{error}</span>
          ) : deleting ? (
            `Delete “${dialog.original.title}”? You cannot undo this in Pactly.`
          ) : (
            'Are you sure you want to change this contract’s status?'
          )}
        </ConfirmationDialog>
      )}
    </>
  )
}
