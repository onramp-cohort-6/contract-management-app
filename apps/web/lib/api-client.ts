import {
  apiErrorSchema,
  type ApiErrorCode,
  sessionResponseSchema,
  createOrganizationIntentSchema,
  loginRequestSchema,
  logoutResponseSchema,
  organizationListResponseSchema,
  organizationResponseSchema,
  registrationEmailResponseSchema,
  registerRequestSchema,
  registerResponseSchema,
  requestRegistrationEmailSchema,
} from '@pactly/contracts'
import type { ZodType } from 'zod'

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

function input<T>(schema: ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value)
  if (!parsed.success)
    throw new ApiError(parsed.error.issues[0]?.message ?? 'Check your entries.')
  return parsed.data
}

export function createApiClient(url: string, send: typeof fetch = fetch) {
  const base = URL.parse(url)
  if (
    !base ||
    !['http:', 'https:'].includes(base.protocol) ||
    base.pathname !== '/' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    (base.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  ) {
    throw new ApiError(
      'Configure an HTTPS API origin or a loopback HTTP origin for local development.',
    )
  }
  const origin = base.origin

  async function request<T>(path: string, schema: ZodType<T>, body?: unknown) {
    let response: Response
    try {
      response = await send(origin + path, {
        method: body === undefined ? 'GET' : 'POST',
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        ...(body !== undefined && {
          headers: { 'Content-Type': 'application/json', 'X-Pactly-CSRF': '1' },
          body: JSON.stringify(body),
        }),
      })
    } catch {
      throw new ApiError(
        'The Pactly API could not be reached. Please try again.',
      )
    }
    const payload: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      const error = apiErrorSchema.safeParse(payload)
      const seconds = Number(response.headers.get('Retry-After'))
      const retryAfter =
        Number.isFinite(seconds) && seconds > 0 ? seconds : undefined
      const message = error.data?.error ?? 'The request could not be completed.'
      throw new ApiError(
        response.status === 429 && retryAfter
          ? `${message} Try again in ${retryAfter} seconds.`
          : message,
        response.status,
        retryAfter,
        error.data?.code,
      )
    }
    const parsed = schema.safeParse(payload)
    if (!parsed.success)
      throw new ApiError('The Pactly API returned an unexpected response.')
    return parsed.data
  }

  return {
    origin,
    me: () => request('/auth/me', sessionResponseSchema),
    login: (body: unknown) =>
      request(
        '/auth/login',
        sessionResponseSchema,
        input(loginRequestSchema, body),
      ),
    refresh: () => request('/auth/refresh', sessionResponseSchema, {}),
    logout: (sessionId: string) =>
      request('/auth/logout', logoutResponseSchema, { sessionId }),
    requestCode: (body: unknown) =>
      request(
        '/auth/register/request',
        registrationEmailResponseSchema,
        input(requestRegistrationEmailSchema, body),
      ),
    register: (body: unknown) =>
      request(
        '/auth/register',
        registerResponseSchema,
        input(registerRequestSchema, body),
      ),
    organizations: () =>
      request('/organizations', organizationListResponseSchema),
    createOrganization: (body: unknown) =>
      request(
        '/organizations',
        organizationResponseSchema,
        input(createOrganizationIntentSchema, body),
      ),
  }
}
