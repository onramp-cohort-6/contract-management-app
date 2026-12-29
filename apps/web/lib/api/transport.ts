import { apiErrorSchema, organizationParamsSchema } from '@pactly/contracts'
import { z, type ZodType } from 'zod'
import { ApiError } from './errors'
export const noContent = z.undefined()
// PDF transfers can reach 20 MB.
export const fileTimeout = 120_000
export const organizationPath = (organizationId: string) =>
  '/organizations/' +
  input(organizationParamsSchema, { organizationId }).organizationId

export function input<T>(schema: ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    if (issue?.code === 'invalid_format' && issue.format === 'uuid')
      throw new ApiError(
        'This link or record is invalid. Please reopen it and try again.',
      )
    if (issue?.code === 'unrecognized_keys')
      throw new ApiError('This request contains unsupported fields.')
    throw new ApiError('Check your entries and try again.')
  }
  return parsed.data
}

export function createTransport(url: string, send: typeof fetch = fetch) {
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

  async function respond(
    path: string,
    method: string,
    body?: unknown,
    timeout = 15_000,
  ) {
    const form = body instanceof FormData
    let response: Response
    try {
      response = await send(origin + path, {
        method,
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(form ? fileTimeout : timeout),
        headers:
          method === 'GET'
            ? undefined
            : {
                'X-Pactly-CSRF': '1',
                ...(body !== undefined &&
                  !form && {
                    'Content-Type': 'application/json',
                  }),
              },
        body: body === undefined || form ? body : JSON.stringify(body),
      })
    } catch {
      throw new ApiError(
        'The Pactly API could not be reached. Please try again.',
      )
    }
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => undefined)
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
    return response
  }

  async function request<T>(
    path: string,
    schema: ZodType<T>,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST',
  ) {
    const response = await respond(path, method, body)
    const payload: unknown =
      response.status === 204
        ? undefined
        : await response.json().catch(() => undefined)
    if (method === 'DELETE' && response.status !== 204)
      throw new ApiError('The Pactly API returned an unexpected response.')
    const parsed = schema.safeParse(payload)
    if (!parsed.success)
      throw new ApiError('The Pactly API returned an unexpected response.')
    return parsed.data
  }

  return { origin, request, respond }
}
type Transport = ReturnType<typeof createTransport>
export type Request = Transport['request']
export type Respond = Transport['respond']
