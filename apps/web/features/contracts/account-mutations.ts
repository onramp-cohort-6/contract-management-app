import {
  createContractIntentSchema,
  type CreateContractIntent,
  type CreateContractRequest,
  type ContractRecord,
  type ContractSummary,
  type ContractStatus,
} from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import { ApiError } from '@/lib/api-client'

export type ContractChange =
  | {
      type: 'create'
      values: CreateContractRequest
      pending?: CreateContractIntent
    }
  | { type: 'edit'; original: ContractRecord; values: CreateContractRequest }
  | { type: 'status'; original: ContractSummary; status: ContractStatus }
  | { type: 'delete'; original: Pick<ContractSummary, 'id' | 'version'> }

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
    if (
      (change.pending &&
        JSON.stringify(change.pending) !== JSON.stringify(intent)) ||
      (previous && JSON.stringify(previous) !== JSON.stringify(intent))
    )
      throw new ApiError(
        'Reopen the original creation request before retrying.',
      )
    // Persist before dispatch. Reopening an uncertain creation uses exactly this payload.
    sessionStorage.setItem(key, JSON.stringify(intent))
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
  const { contract } = await request((api) =>
    api.updateContract(organizationId, id, { ...patch, version }),
  )
  return { id, contract }
}
