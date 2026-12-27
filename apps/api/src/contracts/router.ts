import { Router, type Request } from 'express'
import {
  contractListQuerySchema,
  contractParamsSchema,
  createContractIntentSchema,
  createContractRequestSchema,
  deleteContractRequestSchema,
  tagListResponseSchema,
  updateContractRequestSchema,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
import {
  requireOrganization,
  requireOrganizationRole,
  type TenantLocals,
} from '../organizations/access.js'
import type { createOrganizationService } from '../organizations/service.js'
import {
  contractRemovers,
  contractWriters,
  type createContractService,
} from './service.js'

type Params = Record<string, string>

function contractId(params: Params) {
  const parsed = contractParamsSchema.safeParse(params)
  if (!parsed.success) throw new HttpError(400, 'Invalid contract ID')
  return parsed.data.contractId
}

// Mount behind requireAuth. The organization router does this.
export function createContractRouter(
  organizations: ReturnType<typeof createOrganizationService>,
  contracts: ReturnType<typeof createContractService>,
): Router {
  const router = Router()
  const memberOnly = requireOrganization(organizations)
  const writersOnly = [memberOnly, requireOrganizationRole(...contractWriters)]
  const removersOnly = [
    memberOnly,
    requireOrganizationRole(...contractRemovers),
  ]

  router.get<Params, unknown, unknown, Request['query'], TenantLocals>(
    '/:organizationId/contracts',
    memberOnly,
    async (req, res) => {
      const query = contractListQuerySchema.safeParse(req.query)
      if (!query.success) throw new HttpError(400, 'Invalid contract filters')
      res.json(await contracts.list(res.locals.organization.id, query.data))
    },
  )
  router.post<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/contracts',
    ...writersOnly,
    async (req, res) => {
      const body = createContractIntentSchema
        .or(createContractRequestSchema)
        .safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid contract details')
      const { organization, user } = res.locals
      const { contract, created } = await contracts.create(
        organization.id,
        user.id,
        body.data,
      )
      res.status(created ? 201 : 200).json({ contract })
    },
  )
  router.get<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/contracts/:contractId',
    memberOnly,
    async (req, res) => {
      const contract = await contracts.get(
        res.locals.organization.id,
        contractId(req.params),
      )
      res.json({ contract })
    },
  )
  router.get<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/contracts/:contractId/document',
    memberOnly,
    async (req, res) => {
      res.json(
        await contracts.document(
          res.locals.organization.id,
          contractId(req.params),
        ),
      )
    },
  )
  router.patch<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/contracts/:contractId',
    ...writersOnly,
    async (req, res) => {
      const id = contractId(req.params)
      const body = updateContractRequestSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid contract details')
      const { organization, user } = res.locals
      const contract = await contracts.update(
        organization.id,
        user.id,
        id,
        body.data,
      )
      res.json({ contract })
    },
  )
  router.delete<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/contracts/:contractId',
    ...removersOnly,
    async (req, res) => {
      const { organization, user } = res.locals
      const id = contractId(req.params)
      const body = deleteContractRequestSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid contract version')
      await contracts.remove(organization.id, user.id, id, body.data.version)
      res.status(204).end()
    },
  )
  router.get<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/tags',
    memberOnly,
    async (_req, res) => {
      const tags = await contracts.listTags(res.locals.organization.id)
      res.json(tagListResponseSchema.parse({ tags }))
    },
  )
  return router
}
