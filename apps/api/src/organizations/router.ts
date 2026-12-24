import { Router, type Request } from 'express'
import { rateLimit } from 'express-rate-limit'
import {
  createInvitationRequestSchema,
  createOrganizationIntentSchema,
  createTemplateRequestSchema,
  invitationParamsSchema,
  membershipParamsSchema,
  organizationListResponseSchema,
  organizationMembersResponseSchema,
  organizationResponseSchema,
  templateListResponseSchema,
  updateMembershipRoleRequestSchema,
  updateOrganizationRequestSchema,
} from '@pactly/contracts'
import { requireAuth, type AuthLocals } from '../auth/middleware.js'
import type { createSessionService } from '../auth/session-service.js'
import { HttpError } from '../http-error.js'
import type { createInvitationService } from './invitation-service.js'
import type { createTemplateService } from '../templates/service.js'
import { readPdfUpload } from '../templates/upload.js'

import {
  requireOrganization,
  requireOrganizationRole,
  type TenantLocals,
  type Organizations,
} from './access.js'
export function createOrganizationRouter(
  organizations: Organizations,
  sessions: ReturnType<typeof createSessionService>,
  invitations?: ReturnType<typeof createInvitationService>,
  contracts?: Router,
  templates?: ReturnType<typeof createTemplateService>,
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
  if (templates) {
    router.get<Record<string, string>, unknown, unknown, unknown, TenantLocals>(
      '/:organizationId/templates',
      memberOnly,
      async (_req, res) => {
        const { organization, user } = res.locals
        const accessible = await templates.list(organization.id, user.id)
        res.json(templateListResponseSchema.parse({ templates: accessible }))
      },
    )
    router.post<
      Record<string, string>,
      unknown,
      unknown,
      Request['query'],
      TenantLocals
    >(
      '/:organizationId/templates',
      memberOnly,
      requireOrganizationRole('owner', 'editor'),
      readPdfUpload,
      async (req, res) => {
        const body = createTemplateRequestSchema.safeParse(req.body)
        if (
          !body.success ||
          (body.data.sourceType === 'pdf') !== Boolean(req.file)
        )
          throw new HttpError(400, 'Invalid template input')
        const { organization, user } = res.locals
        res
          .status(201)
          .json(
            await templates.create(
              organization.id,
              user.id,
              body.data,
              req.file,
            ),
          )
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
