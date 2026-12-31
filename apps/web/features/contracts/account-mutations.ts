import {
  createContractIntentSchema,
  maxContractRequestBytes,
  type CreateContractIntent,
  type CreateContractRequest,
  type ContractRecord,
  type ContractSummary,
  type ContractStatus,
} from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { ApiError, errorMessage } from '@/lib/api-client'

// The API rejects larger requests.
function checkRequestSize(body: string) {
  if (new TextEncoder().encode(body).byteLength > maxContractRequestBytes)
    throw new ApiError(
      'This contract exceeds the 400 KB request limit. Shorten the agreement, notes or terms and try again.',
      413,
    )
}

export type ContractChange =
  | {
      type: 'create'
      values: CreateContractRequest
      pending?: CreateContractIntent
    }
  | { type: 'edit'; original: ContractRecord; values: CreateContractRequest }
  | { type: 'status'; original: ContractSummary; status: ContractStatus }
  | {
      type: 'delete'
      original: Pick<ContractSummary, 'id' | 'version' | 'title'>
    }

// Creations are retried with their original request. For other changes without
// a definite answer, the API may already have saved them.
export function changeFailureMessage(
  type: ContractChange['type'],
  cause: unknown,
) {
  const message = errorMessage(cause)
  const definite =
    cause instanceof ApiError && cause.status && cause.status < 500
  return type === 'create' || definite
    ? message
    : `${message} The change may have been saved, so check the contract before trying again.`
}

export function restoreExpiredUpload(
  change: ContractChange,
  error: unknown,
  pending: CreateContractIntent | undefined,
) {
  if (
    change.type !== 'create' ||
    pending ||
    !change.values.documentUploadId ||
    !(error instanceof ApiError) ||
    error.status !== 409 ||
    error.code !== 'contract_upload_unavailable'
  )
    return
  return { ...change.values, documentUploadId: undefined }
}

export function pendingCreation(key: string) {
  try {
    const value = sessionStorage.getItem(key)
    return value === null
      ? undefined
      : createContractIntentSchema.parse(JSON.parse(value))
  } catch {
    throw new ApiError('The stored creation request could not be read.')
  }
}

function clearOwnedCreation(key: string, requestId: string) {
  try {
    if (pendingCreation(key)?.requestId === requestId)
      sessionStorage.removeItem(key)
  } catch {
    // Leave unreadable entries intact and preserve the original API outcome.
  }
}

export async function saveContract(
  request: AccountRequest,
  organizationId: string,
  key: string,
  change: ContractChange,
) {
  if (change.type === 'create') {
    const previous = pendingCreation(key)
    const intent = createContractIntentSchema.parse({
      ...change.values,
      requestId: change.pending?.requestId ?? crypto.randomUUID(),
    })
    const body = JSON.stringify(intent)
    if (
      (change.pending && JSON.stringify(change.pending) !== body) ||
      (previous && JSON.stringify(previous) !== body)
    )
      throw new ApiError(
        'Reopen the original creation request before retrying.',
      )
    if (!change.pending) checkRequestSize(body)
    // Persist before dispatch. Reopening an uncertain creation uses exactly this payload.
    try {
      sessionStorage.setItem(key, body)
    } catch {
      throw new ApiError(
        'This tab could not save the creation request. Free up browser storage and try again.',
      )
    }
    try {
      const { contract } = await request((api) =>
        api.createContract(organizationId, intent),
      )
      clearOwnedCreation(key, intent.requestId)
      return { id: contract.id, contract }
    } catch (error) {
      if (
        error instanceof ApiError &&
        ((error.status === 409 &&
          error.code === 'contract_creation_conflict') ||
          (error.status === 409 &&
            error.code === 'contract_upload_unavailable') ||
          (error.status === 404 &&
            error.code === 'contract_creation_unavailable'))
      )
        clearOwnedCreation(key, intent.requestId)
      throw error
    }
  }
  const { id, version } = change.original
  if (change.type === 'delete') {
    await request((api) => api.deleteContract(organizationId, id, version))
    return { id }
  }
  const patch =
    change.type === 'status' ? { status: change.status } : change.values
  const body = { ...patch, version }
  checkRequestSize(JSON.stringify(body))
  const { contract } = await request((api) =>
    api.updateContract(organizationId, id, body),
  )
  return { id, contract }
}
