import {
  organizationMembersResponseSchema,
  membershipParamsSchema,
  organizationMemberResponseSchema,
  updateMembershipRoleRequestSchema,
} from '@pactly/contracts'
import { type Request, input, organizationPath, noContent } from './transport'
export function membersEndpoints(request: Request) {
  return {
    members: (organizationId: string) =>
      request(
        organizationPath(organizationId) + '/members',
        organizationMembersResponseSchema,
      ),
    changeMemberRole: (
      organizationId: string,
      membershipId: string,
      body: unknown,
    ) => {
      const ids = input(membershipParamsSchema, {
        organizationId,
        membershipId,
      })
      return request(
        organizationPath(ids.organizationId) + '/members/' + ids.membershipId,
        organizationMemberResponseSchema,
        input(updateMembershipRoleRequestSchema, body),
        'PATCH',
      )
    },
    removeMember: (organizationId: string, membershipId: string) => {
      const ids = input(membershipParamsSchema, {
        organizationId,
        membershipId,
      })
      return request(
        organizationPath(ids.organizationId) + '/members/' + ids.membershipId,
        noContent,
        undefined,
        'DELETE',
      )
    },
  }
}
