import { Router, type Request } from 'express'
import {
  contractListQuerySchema,
  contractParamsSchema,
  contractPdfQuerySchema,
  contractUploadResponseSchema,
  createContractIntentSchema,
  createContractRequestSchema,
  deleteContractRequestSchema,
  tagListResponseSchema,
  updateContractRequestSchema,
} from '@pactly/contracts'
import { readPdfUpload } from '../documents/pdf-upload.js'
import { sendFile } from '../documents/send-file.js'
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
import type { createContractUploads } from './uploads.js'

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
  uploads: ReturnType<typeof createContractUploads>,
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
  // Stores a PDF and returns its text for review before the contract is saved.
  router.post<Params, unknown, unknown, Request['query'], TenantLocals>(
    '/:organizationId/contracts/pdf-uploads',
    ...writersOnly,
    readPdfUpload,
    async (req, res) => {
      if (!req.file) throw new HttpError(400, 'Choose a PDF file')
      const { organization, user } = res.locals
      const upload = await uploads.stage(
        organization.id,
        user.id,
        req.file,
        contractWriters,
      )
      res.status(201).json(contractUploadResponseSchema.parse(upload))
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
  router.get<Params, unknown, unknown, unknown, TenantLocals>(
    '/:organizationId/contracts/:contractId/document/pdf',
    memberOnly,
    async (req, res) => {
      const query = contractPdfQuerySchema.safeParse(req.query)
      if (!query.success) throw new HttpError(400, 'Invalid document version')
      await sendFile(
        res,
        await uploads.download(
          res.locals.organization.id,
          contractId(req.params),
          query.data.versionNumber,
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
