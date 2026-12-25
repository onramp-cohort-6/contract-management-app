import type { RequestHandler } from 'express'
import {
  organizationParamsSchema,
  type MembershipRole,
  type OrganizationSummary,
} from '@pactly/contracts'
import type { AuthLocals } from '../auth/middleware.js'
import { HttpError } from '../http-error.js'
import type { createOrganizationService } from './service.js'
export type Organizations = ReturnType<typeof createOrganizationService>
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
