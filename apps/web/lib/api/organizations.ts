import {
  organizationListResponseSchema,
  organizationResponseSchema,
  createOrganizationIntentSchema,
  updateOrganizationRequestSchema,
} from '@pactly/contracts'
import { type Request, input, organizationPath } from './transport'
export function organizationsEndpoints(request: Request) {
  return {
    organizations: () =>
      request('/organizations', organizationListResponseSchema),
    createOrganization: (body: unknown) =>
      request(
        '/organizations',
        organizationResponseSchema,
        input(createOrganizationIntentSchema, body),
      ),
    updateOrganization: (organizationId: string, body: unknown) =>
      request(
        organizationPath(organizationId),
        organizationResponseSchema,
        input(updateOrganizationRequestSchema, body),
        'PATCH',
      ),
  }
}
