import type { DemoSession } from '../../features/workspace/demo-session'
import type { Role } from '../../lib/demo-models'

export function withMembershipRole(
  session: DemoSession,
  role: Role,
): DemoSession {
  return {
    ...session,
    organizations: session.organizations.map((org) =>
      org.id === session.orgId
        ? {
            ...org,
            members: org.members.map((member) =>
              member.email === session.profileEmail
                ? { ...member, role }
                : member,
            ),
          }
        : org,
    ),
  }
}
