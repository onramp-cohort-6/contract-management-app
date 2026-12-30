import { pipeline } from 'node:stream/promises'
import { Router, type Request } from 'express'
import {
  createTemplateRequestSchema,
  deleteTemplateRequestSchema,
  templateDetailResponseSchema,
  templateDownloadQuerySchema,
  templateListResponseSchema,
  templateParamsSchema,
  templateTextResponseSchema,
  updateTemplateRequestSchema,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
import {
  requireOrganization,
  requireOrganizationRole,
  type Organizations,
  type TenantLocals,
} from '../organizations/access.js'
import {
  templateRemovers,
  templateWriters,
  type createTemplateService,
} from './service.js'
import { readPdfUpload } from './upload.js'

function versionQuery(query: unknown) {
  const parsed = templateDownloadQuerySchema.safeParse(query)
  if (!parsed.success) throw new HttpError(400, 'Invalid template version')
  return parsed.data.versionId
}

function templateId(params: Record<string, string>) {
  const parsed = templateParamsSchema.safeParse(params)
  if (!parsed.success) throw new HttpError(400, 'Invalid template ID')
  return parsed.data.templateId
}

// Mount behind requireAuth. The organization router does this.
export function createTemplateRouter(
  organizations: Organizations,
  templates: ReturnType<typeof createTemplateService>,
): Router {
  const router = Router()
  const memberOnly = requireOrganization(organizations)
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
    requireOrganizationRole(...templateWriters),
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
          await templates.create(organization.id, user.id, body.data, req.file),
        )
    },
  )
  router.get<
    Record<string, string>,
    unknown,
    unknown,
    Request['query'],
    TenantLocals
  >('/:organizationId/templates/:templateId', memberOnly, async (req, res) => {
    const { organization, user } = res.locals
    const detail = await templates.get(
      organization.id,
      user.id,
      templateId(req.params),
    )
    res.json(templateDetailResponseSchema.parse(detail))
  })
  router.get<
    Record<string, string>,
    unknown,
    unknown,
    Request['query'],
    TenantLocals
  >(
    '/:organizationId/templates/:templateId/download',
    memberOnly,
    async (req, res) => {
      const id = templateId(req.params)
      const versionId = versionQuery(req.query)
      const { organization, user } = res.locals
      const file = await templates.download(
        organization.id,
        user.id,
        id,
        versionId,
      )
      // Set the type last because attachment() infers one from the filename.
      res.attachment(file.filename)
      res.set('Content-Type', file.contentType)
      if (file.contentLength !== undefined)
        res.set('Content-Length', String(file.contentLength))
      try {
        await pipeline(file.body, res)
      } catch (error) {
        // The client cancelled. The pipeline has already closed both streams.
        if (
          !(error instanceof Error) ||
          !('code' in error) ||
          error.code !== 'ERR_STREAM_PREMATURE_CLOSE'
        )
          throw error
      }
    },
  )
  router.get<
    Record<string, string>,
    unknown,
    unknown,
    Request['query'],
    TenantLocals
  >(
    '/:organizationId/templates/:templateId/text',
    memberOnly,
    async (req, res) => {
      const id = templateId(req.params)
      const versionId = versionQuery(req.query)
      const { organization, user } = res.locals
      res.json(
        templateTextResponseSchema.parse(
          await templates.text(organization.id, user.id, id, versionId),
        ),
      )
    },
  )
  router.post<
    Record<string, string>,
    unknown,
    unknown,
    Request['query'],
    TenantLocals
  >(
    '/:organizationId/templates/:templateId/text/retry',
    memberOnly,
    requireOrganizationRole(...templateWriters),
    async (req, res) => {
      const { organization, user } = res.locals
      await templates.retryExtraction(
        organization.id,
        user.id,
        templateId(req.params),
      )
      res.status(202).end()
    },
  )
  router.patch<
    Record<string, string>,
    unknown,
    unknown,
    Request['query'],
    TenantLocals
  >(
    '/:organizationId/templates/:templateId',
    memberOnly,
    requireOrganizationRole(...templateWriters),
    readPdfUpload,
    async (req, res) => {
      const id = templateId(req.params)
      // Multipart fields arrive as strings. Keep JSON versions strictly numeric.
      const fields = req.body
      if (
        req.is('multipart/form-data') &&
        fields &&
        typeof fields === 'object' &&
        'version' in fields &&
        typeof fields.version === 'string' &&
        /^[1-9]\d*$/.test(fields.version)
      )
        fields.version = Number(fields.version)
      const body = updateTemplateRequestSchema.safeParse(fields)
      if (!body.success) throw new HttpError(400, 'Invalid template input')
      const { name, description, contentText } = body.data
      if (
        (req.file && contentText !== undefined) ||
        (!req.file &&
          name === undefined &&
          description === undefined &&
          contentText === undefined)
      )
        throw new HttpError(400, 'Invalid template input')
      const { organization, user } = res.locals
      res.json(
        await templates.update(
          organization.id,
          user.id,
          id,
          body.data,
          req.file,
        ),
      )
    },
  )
  router.delete<
    Record<string, string>,
    unknown,
    unknown,
    Request['query'],
    TenantLocals
  >(
    '/:organizationId/templates/:templateId',
    memberOnly,
    requireOrganizationRole(...templateRemovers),
    async (req, res) => {
      const { organization, user } = res.locals
      const body = deleteTemplateRequestSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid template input')
      await templates.remove(
        organization.id,
        user.id,
        templateId(req.params),
        body.data.version,
      )
      res.status(204).end()
    },
  )
  return router
}
