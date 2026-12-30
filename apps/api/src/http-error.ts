import type { ApiErrorCode } from '@pactly/contracts'

export class HttpError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 503,
    message: string,
    readonly code?: ApiErrorCode,
  ) {
    super(message)
  }
}
