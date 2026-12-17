import { z } from 'zod'
import { organizationSchema, roleSchema } from '@/lib/demo-models'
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
  accessibleOrgIds: ['o1', 'o2'],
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
      (item) => item.email.toLowerCase() === normalizedEmail,
    )
    return member ? [{ org, member }] : []
  })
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
  return session
}

export function readDemoSession(): DemoSession | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    return parseDemoSession(JSON.parse(raw))
  } catch {
    return null
  }
}
export function writeDemoSession(value: DemoSession) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
