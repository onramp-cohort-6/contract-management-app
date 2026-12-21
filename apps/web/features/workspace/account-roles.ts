import type { MembershipRole } from '@pactly/contracts'
import type { Role } from '@/lib/demo-models'

export const roleLabels = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
} as const satisfies Record<MembershipRole, Role>

export const accountRoles = {
  Owner: 'owner',
  Editor: 'editor',
  Viewer: 'viewer',
} as const satisfies Record<Role, MembershipRole>
