import { Router, type Request, type RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import {
  createInvitationRequestSchema,
  createOrganizationIntentSchema,
  invitationParamsSchema,
  membershipParamsSchema,
  organizationListResponseSchema,
  organizationMembersResponseSchema,
  organizationParamsSchema,
  organizationResponseSchema,
  updateMembershipRoleRequestSchema,
  updateOrganizationRequestSchema,
  type MembershipRole,
  type OrganizationSummary,
} from '@pactly/contracts'
import { requireAuth, type AuthLocals } from '../auth/router.js'
import type { createSessionService } from '../auth/session-service.js'
import { HttpError } from '../http-error.js'
import type { createOrganizationService } from './service.js'
import type { createInvitationService } from './invitation-service.js'

type Organizations = ReturnType<typeof createOrganizationService>
export type TenantLocals = AuthLocals & { organization: OrganizationSummary }
type TenantHandler = RequestHandler<
  Record<string, string>,
  unknown,
  unknown,
  unknown,
  TenantLocals
>

export function requireOrganization(
  organizations: Organizations,
): TenantHandler {
  return async (req, res, next) => {
    const params = organizationParamsSchema.safeParse(req.params)
    if (!params.success) throw new HttpError(400, 'Invalid organization ID')
    const organization = await organizations.findAccessible(
      res.locals.user.id,
      params.data.organizationId,
    )
    if (!organization) throw new HttpError(404, 'Organization not found')
    res.locals.organization = organization
    next()
  }
}

export function requireOrganizationRole(
  ...roles: MembershipRole[]
): TenantHandler {
  return (_req, res, next) => {
    if (!roles.includes(res.locals.organization.role)) {
      throw new HttpError(403, 'Insufficient organization permissions')
    }
    next()
  }
}

export function createOrganizationRouter(
  organizations: Organizations,
  sessions: ReturnType<typeof createSessionService>,
  invitations?: ReturnType<typeof createInvitationService>,
  contracts?: Router,
): Router {
  const router = Router()
  const memberOnly = requireOrganization(organizations)
  const ownerOnly = [memberOnly, requireOrganizationRole('owner')]
  router.use(requireAuth(sessions))
  if (contracts) router.use(contracts)
  if (invitations) {
    router.get<Record<string, string>, unknown, unknown, unknown, TenantLocals>(
      '/:organizationId/invitations',
      ...ownerOnly,
      async (_req, res) => {
        const { organization, user } = res.locals
        res.json(await invitations.list(organization.id, user.id))
      },
    )
    router.post<
      Record<string, string>,
      unknown,
      unknown,
      Request['query'],
      TenantLocals
    >(
      '/:organizationId/invitations',
      ...ownerOnly,
      rateLimit({
        windowMs: 15 * 60_000,
        limit: 10,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many invitation requests' },
      }),
      async (req, res) => {
        const body = createInvitationRequestSchema.safeParse(req.body)
        if (!body.success) throw new HttpError(400, 'Invalid invitation input')
        const { organization, user } = res.locals
        res
          .status(201)
          .json(await invitations.create(organization.id, user.id, body.data))
      },
    )
    router.delete<
      Record<string, string>,
      unknown,
      unknown,
      unknown,
      TenantLocals
    >(
      '/:organizationId/invitations/:invitationId',
      ...ownerOnly,
      async (req, res) => {
        const params = invitationParamsSchema.safeParse(req.params)
        if (!params.success) throw new HttpError(400, 'Invalid invitation ID')
        const { organization, user } = res.locals
        await invitations.revoke(
          organization.id,
          user.id,
          params.data.invitationId,
        )
        res.status(204).end()
      },
    )
  }
  router.get<Record<string, string>, unknown, unknown, unknown, AuthLocals>(
    '/',
    async (_req, res) => {
      const accessible = await organizations.list(res.locals.user.id)
      res.json(
        organizationListResponseSchema.parse({ organizations: accessible }),
      )
    },
  )
  router.post<Record<string, string>, unknown, unknown, unknown, AuthLocals>(
    '/',
    async (req, res) => {
      const body = createOrganizationIntentSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid organization input')
      const { organization, created } = await organizations.create(
        res.locals.user.id,
        body.data,
      )
      res
        .status(created ? 201 : 200)
        .json(organizationResponseSchema.parse({ organization }))
    },
  )
  router.get<Record<string, string>, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId',
    memberOnly,
    (_req, res) => {
      res.json(
        organizationResponseSchema.parse({
          organization: res.locals.organization,
        }),
      )
    },
  )
  router.get<Record<string, string>, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/members',
    memberOnly,
    async (_req, res) => {
      const { organization, user } = res.locals
      const members = await organizations.listMembers(organization.id, user.id)
      res.json(organizationMembersResponseSchema.parse({ members }))
    },
  )
  router.patch<Record<string, string>, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId',
    ...ownerOnly,
    async (req, res) => {
      const body = updateOrganizationRequestSchema.safeParse(req.body)
      if (!body.success)
        throw new HttpError(400, 'Invalid organization settings')
      const { organization, user } = res.locals
      const updated = await organizations.updateSettings(
        organization.id,
        user.id,
        body.data,
      )
      res.json(organizationResponseSchema.parse({ organization: updated }))
    },
  )
  router.patch<Record<string, string>, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/members/:membershipId',
    ...ownerOnly,
    async (req, res) => {
      const params = membershipParamsSchema.safeParse(req.params)
      if (!params.success) throw new HttpError(400, 'Invalid membership ID')
      const body = updateMembershipRoleRequestSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid membership role')
      const { organization, user } = res.locals
      const response = await organizations.changeMemberRole(
        organization.id,
        user.id,
        params.data.membershipId,
        body.data.role,
      )
      res.json(response)
    },
  )
  router.delete<
    Record<string, string>,
    unknown,
    unknown,
    unknown,
    TenantLocals
  >(
    '/:organizationId/members/:membershipId',
    ...ownerOnly,
    async (req, res) => {
      const params = membershipParamsSchema.safeParse(req.params)
      if (!params.success) throw new HttpError(400, 'Invalid membership ID')
      const { organization, user } = res.locals
      await organizations.removeMember(
        organization.id,
        user.id,
        params.data.membershipId,
      )
      res.status(204).end()
    },
  )
  return router
}
