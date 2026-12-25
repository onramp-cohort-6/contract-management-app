import {
  invitationsResponseSchema,
  invitationResponseSchema,
  createInvitationRequestSchema,
  invitationParamsSchema,
  acceptInvitationResponseSchema,
  acceptInvitationRequestSchema,
  registerFromInvitationResponseSchema,
  registerFromInvitationRequestSchema,
} from '@pactly/contracts'
import { type Request, input, organizationPath, noContent } from './transport'
export function invitationsEndpoints(request: Request) {
  return {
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
