import { createTransport } from './api/transport'
import { authEndpoints } from './api/auth'
import { organizationsEndpoints } from './api/organizations'
import { membersEndpoints } from './api/members'
import { invitationsEndpoints } from './api/invitations'
import { contractsEndpoints } from './api/contracts'
import {
  createTemplateRequestSchema,
  templateDetailResponseSchema,
  templateListResponseSchema,
  templateParamsSchema,
  templateResponseSchema,
  updateTemplateRequestSchema,
} from '@pactly/contracts'
import { ApiError } from './api/errors'
import {
  fileTimeout,
  input,
  noContent,
  organizationPath,
} from './api/transport'

function templatePath(organizationId: string, templateId: string) {
  const ids = input(templateParamsSchema, { organizationId, templateId })
  return organizationPath(ids.organizationId) + '/templates/' + ids.templateId
}

function templateForm(fields: Record<string, unknown>, file?: File) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields))
    if (typeof value === 'string') form.set(key, value)
  if (file) form.set('file', file)
  return form
}

export type TemplateChanges = {
  name: string
  description: string
  contentText?: string
  file?: File
}
export {
  ApiError,
  errorMessage,
  isTerminalOrganizationCreationError,
} from './api/errors'
export function createApiClient(url: string, send: typeof fetch = fetch) {
  const { origin, request, respond } = createTransport(url, send)
  return {
    origin,
    ...authEndpoints(request),
    ...organizationsEndpoints(request),
    ...membersEndpoints(request),
    ...invitationsEndpoints(request),
    ...contractsEndpoints(request),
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
      { file, ...fields }: TemplateChanges & { expectedUpdatedAt: string },
    ) =>
      request(
        templatePath(organizationId, templateId),
        templateResponseSchema,
        templateForm(input(updateTemplateRequestSchema, fields), file),
        'PATCH',
      ),
    deleteTemplate: (organizationId: string, templateId: string) =>
      request(
        templatePath(organizationId, templateId),
        noContent,
        undefined,
        'DELETE',
      ),
    downloadTemplate: async (organizationId: string, templateId: string) => {
      const response = await respond(
        templatePath(organizationId, templateId) + '/download',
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
