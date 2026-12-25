import type { ApiErrorCode } from '@pactly/contracts'
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfter?: number,
    readonly code?: ApiErrorCode,
  ) {
    super(message)
  }
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Something went wrong. Please try again.'
}

export function isTerminalOrganizationCreationError(error: unknown) {
  return (
    error instanceof ApiError &&
    ((error.status === 404 &&
      error.code === 'organization_creation_unavailable') ||
      (error.status === 409 && error.code === 'organization_creation_conflict'))
  )
}
