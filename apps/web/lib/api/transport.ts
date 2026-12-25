import { apiErrorSchema, organizationParamsSchema } from '@pactly/contracts'
import { z, type ZodType } from 'zod'
import { ApiError } from './errors'
export const noContent = z.undefined()
export const organizationPath = (organizationId: string) =>
  '/organizations/' +
  input(organizationParamsSchema, { organizationId }).organizationId

export function input<T>(schema: ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value)
  if (!parsed.success)
    throw new ApiError(parsed.error.issues[0]?.message ?? 'Check your entries.')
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

  async function request<T>(
    path: string,
    schema: ZodType<T>,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST',
  ) {
    let response: Response
    try {
      response = await send(origin + path, {
        method,
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers:
          method === 'GET'
            ? undefined
            : {
                'X-Pactly-CSRF': '1',
                ...(body !== undefined && {
                  'Content-Type': 'application/json',
                }),
              },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new ApiError(
        'The Pactly API could not be reached. Please try again.',
      )
    }
    const payload: unknown =
      response.status === 204
        ? undefined
        : await response.json().catch(() => undefined)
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
    if (method === 'DELETE' && response.status !== 204)
      throw new ApiError('The Pactly API returned an unexpected response.')
    const parsed = schema.safeParse(payload)
    if (!parsed.success)
      throw new ApiError('The Pactly API returned an unexpected response.')
    return parsed.data
  }

  return { origin, request }
}
export type Request = ReturnType<typeof createTransport>['request']
