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
  acceptInvitationRequestSchema,
  acceptInvitationResponseSchema,
  createInvitationRequestSchema,
  invitationParamsSchema,
  invitationResponseSchema,
  invitationsResponseSchema,
  membershipParamsSchema,
  organizationMembersResponseSchema,
  organizationMemberResponseSchema,
  organizationParamsSchema,
  registerFromInvitationRequestSchema,
  registerFromInvitationResponseSchema,
  updateMembershipRoleRequestSchema,
  updateOrganizationRequestSchema,
  contractListQuerySchema,
  contractListResponseSchema,
  contractParamsSchema,
  contractResponseSchema,
  deleteContractRequestSchema,
  createContractIntentSchema,
  updateContractRequestSchema,
  tagListResponseSchema,
} from '@pactly/contracts'
import { z, type ZodType } from 'zod'

const noContent = z.undefined()
const organizationPath = (organizationId: string) =>
  '/organizations/' +
  input(organizationParamsSchema, { organizationId }).organizationId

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
    members: (organizationId: string) =>
      request(
        organizationPath(organizationId) + '/members',
        organizationMembersResponseSchema,
      ),
    changeMemberRole: (
      organizationId: string,
      membershipId: string,
      body: unknown,
    ) => {
      const ids = input(membershipParamsSchema, {
        organizationId,
        membershipId,
      })
      return request(
        organizationPath(ids.organizationId) + '/members/' + ids.membershipId,
        organizationMemberResponseSchema,
        input(updateMembershipRoleRequestSchema, body),
        'PATCH',
      )
    },
    removeMember: (organizationId: string, membershipId: string) => {
      const ids = input(membershipParamsSchema, {
        organizationId,
        membershipId,
      })
      return request(
        organizationPath(ids.organizationId) + '/members/' + ids.membershipId,
        noContent,
        undefined,
        'DELETE',
      )
    },
    invitations: (organizationId: string) =>
      request(
        organizationPath(organizationId) + '/invitations',
        invitationsResponseSchema,
      ),
    createInvitation: (organizationId: string, body: unknown) =>
      request(
        organizationPath(organizationId) + '/invitations',
        invitationResponseSchema,
        input(createInvitationRequestSchema, body),
      ),
    revokeInvitation: (organizationId: string, invitationId: string) => {
      const ids = input(invitationParamsSchema, {
        organizationId,
        invitationId,
      })
      return request(
        organizationPath(ids.organizationId) +
          '/invitations/' +
          ids.invitationId,
        noContent,
        undefined,
        'DELETE',
      )
    },
    updateOrganization: (organizationId: string, body: unknown) =>
      request(
        organizationPath(organizationId),
        organizationResponseSchema,
        input(updateOrganizationRequestSchema, body),
        'PATCH',
      ),
    contracts: (organizationId: string, query: unknown) => {
      const params = new URLSearchParams()
      const filters = input(contractListQuerySchema, query)
      for (const [name, value] of Object.entries(filters))
        for (const item of [value].flat())
          if (item !== undefined && item !== '')
            params.append(name, String(item))
      return request(
        `${organizationPath(organizationId)}/contracts?${params}`,
        contractListResponseSchema,
      )
    },
    tags: (organizationId: string) =>
      request(
        organizationPath(organizationId) + '/tags',
        tagListResponseSchema,
      ),
    createContract: (organizationId: string, body: unknown) =>
      request(
        organizationPath(organizationId) + '/contracts',
        contractResponseSchema,
        input(createContractIntentSchema, body),
      ),
    updateContract: (
      organizationId: string,
      contractId: string,
      body: unknown,
    ) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) + '/contracts/' + ids.contractId,
        contractResponseSchema,
        input(updateContractRequestSchema, body),
        'PATCH',
      )
    },
    deleteContract: (
      organizationId: string,
      contractId: string,
      version: number,
    ) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) + '/contracts/' + ids.contractId,
        noContent,
        input(deleteContractRequestSchema, { version }),
        'DELETE',
      )
    },
    contract: (organizationId: string, contractId: string) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) + '/contracts/' + ids.contractId,
        contractResponseSchema,
      )
    },
    acceptInvitation: (body: unknown) =>
      request(
        '/auth/invitations/accept',
        acceptInvitationResponseSchema,
        input(acceptInvitationRequestSchema, body),
      ),
    registerFromInvitation: (body: unknown) =>
      request(
        '/auth/invitations/register',
        registerFromInvitationResponseSchema,
        input(registerFromInvitationRequestSchema, body),
      ),
  }
}
