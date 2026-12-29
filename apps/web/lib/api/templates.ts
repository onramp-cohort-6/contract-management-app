import {
  createTemplateRequestSchema,
  deleteTemplateRequestSchema,
  templateDetailResponseSchema,
  templateDownloadQuerySchema,
  templateListResponseSchema,
  templateParamsSchema,
  templateResponseSchema,
  updateTemplateRequestSchema,
} from '@pactly/contracts'
import { ApiError } from './errors'
import {
  type Request,
  type Respond,
  fileTimeout,
  input,
  noContent,
  organizationPath,
} from './transport'

function templatePath(organizationId: string, templateId: string) {
  const ids = input(templateParamsSchema, { organizationId, templateId })
  return organizationPath(ids.organizationId) + '/templates/' + ids.templateId
}

function templateForm(fields: Record<string, unknown>, file?: File) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields))
    if (typeof value === 'string' || typeof value === 'number')
      form.set(key, String(value))
  if (file) form.set('file', file)
  return form
}

export type TemplateChanges = {
  name: string
  description: string
  contentText?: string
  file?: File
}

export function templatesEndpoints(request: Request, respond: Respond) {
  return {
    templates: (organizationId: string) =>
      request(
        organizationPath(organizationId) + '/templates',
        templateListResponseSchema,
      ),
    template: (organizationId: string, templateId: string) =>
      request(
        templatePath(organizationId, templateId),
        templateDetailResponseSchema,
      ),
    createTemplate: (
      organizationId: string,
      { file, ...fields }: TemplateChanges,
    ) =>
      request(
        organizationPath(organizationId) + '/templates',
        templateResponseSchema,
        templateForm(
          input(createTemplateRequestSchema, {
            ...fields,
            sourceType: file ? 'pdf' : 'text',
          }),
          file,
        ),
      ),
    updateTemplate: (
      organizationId: string,
      templateId: string,
      { file, ...fields }: TemplateChanges & { version: number },
    ) =>
      request(
        templatePath(organizationId, templateId),
        templateResponseSchema,
        templateForm(input(updateTemplateRequestSchema, fields), file),
        'PATCH',
      ),
    deleteTemplate: (
      organizationId: string,
      templateId: string,
      version: number,
    ) =>
      request(
        templatePath(organizationId, templateId),
        noContent,
        input(deleteTemplateRequestSchema, { version }),
        'DELETE',
      ),
    downloadTemplate: async (
      organizationId: string,
      templateId: string,
      versionId?: string,
    ) => {
      const query = new URLSearchParams(
        input(templateDownloadQuerySchema, versionId ? { versionId } : {}),
      )
      const response = await respond(
        `${templatePath(organizationId, templateId)}/download?${query}`,
        'GET',
        undefined,
        fileTimeout,
      )
      return response.blob().catch(() => {
        throw new ApiError('The download was interrupted. Please try again.')
      })
    },
  }
}
