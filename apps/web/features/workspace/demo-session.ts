import { z } from 'zod'
import { organizationSchema, roleSchema, type Role } from '@/lib/demo-models'
import { initialOrganizations } from '@/lib/demo-data'

const KEY = 'pactly-demo-session-v1'
const sessionSchema = z.object({
  organizations: z.array(organizationSchema).min(1),
  accessibleOrgIds: z.array(z.string()),
  orgId: z.string(),
  role: roleSchema,
  profileName: z.string(),
  profileEmail: z.string(),
  authenticated: z.boolean(),
  pendingPdfDeletes: z.array(z.string()).optional(),
})
export type DemoSession = z.infer<typeof sessionSchema>

export const initialDemoSession: DemoSession = {
  organizations: initialOrganizations,
  accessibleOrgIds: ['o1'],
  orgId: 'o1',
  role: 'Owner',
  profileName: 'Sarah Mitchell',
  profileEmail: 'sarah@northstar.com',
  authenticated: true,
}

export function findDemoMemberships(
  organizations: DemoSession['organizations'],
  email: string,
) {
  const normalizedEmail = email.trim().toLowerCase()
  return organizations.flatMap((org) => {
    const member = org.members.find(
      (item) => item.email.trim().toLowerCase() === normalizedEmail,
    )
    return member ? [{ org, member }] : []
  })
}

export function activeDemoMembership(session: DemoSession, orgId: string) {
  if (
    !session.authenticated ||
    session.orgId !== orgId ||
    !session.accessibleOrgIds.includes(orgId)
  )
    return
  return findDemoMemberships(session.organizations, session.profileEmail).find(
    ({ org }) => org.id === orgId,
  )
}

export function reconcileDemoSession(session: DemoSession): DemoSession {
  const memberships = findDemoMemberships(
    session.organizations,
    session.profileEmail,
  )
  const active =
    memberships.find(({ org }) => org.id === session.orgId) ?? memberships[0]
  return {
    ...session,
    accessibleOrgIds: memberships.map(({ org }) => org.id),
    orgId: active?.org.id ?? session.orgId,
    role: active?.member.role ?? 'Viewer',
    authenticated: session.authenticated && Boolean(active),
  }
}

export function signInDemoMember(
  session: DemoSession,
  email: string,
): DemoSession {
  const membership = findDemoMemberships(session.organizations, email)[0]
  if (!membership)
    throw new Error(
      'Use the email address of a current demo member or accept an invitation.',
    )
  return reconcileDemoSession({
    ...session,
    orgId: membership.org.id,
    profileName: membership.member.name,
    profileEmail: membership.member.email,
    authenticated: true,
  })
}

export function permittedRolePreviews(membershipRole: Role): Role[] {
  return roleSchema.options.slice(roleSchema.options.indexOf(membershipRole))
}

export function parseDemoSession(value: unknown): DemoSession | null {
  const result = sessionSchema.safeParse(value)
  if (!result.success) return null
  const session = result.data
  if (!session.organizations.some((org) => org.id === session.orgId))
    return null

  for (const org of session.organizations) {
    for (const contract of org.contracts) {
      if (contract.processing === 'Processing') contract.processing = 'Pending'
    }
  }
  return reconcileDemoSession(session)
}

export function readDemoSession(): DemoSession | null {
  const raw = sessionStorage.getItem(KEY)
  if (raw === null) return null
  const restored = parseDemoSession(JSON.parse(raw))
  if (!restored) throw new Error('The saved demo session could not be read.')
  return restored
}
export function writeDemoSession(value: DemoSession) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
