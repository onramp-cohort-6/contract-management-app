import { z } from 'zod'
import { dateFromNow, today } from '@/lib/dates'
import { roleSchema, type Organization, type Role } from '@/lib/demo-models'
import {
  activeDemoMembership,
  findDemoMemberships,
  reconcileDemoSession,
  type DemoSession,
} from './demo-session'

const emailKey = (email: string) => email.trim().toLowerCase()

function validatedEmail(email: string) {
  const normalized = emailKey(email)
  if (!z.email().safeParse(normalized).success)
    throw new Error('Enter a valid email address.')
  return normalized
}

export function managedWorkspace(session: DemoSession, orgId: string) {
  return activeDemoMembership(session, orgId)?.org
}

function requireWorkspace(
  session: DemoSession,
  orgId: string,
  ownerOnly = false,
) {
  const membership = activeDemoMembership(session, orgId)
  if (!membership) throw new Error('This workspace is no longer available.')
  if (ownerOnly && membership.member.role !== 'Owner')
    throw new Error('Only owners can make this workspace change.')
  return membership.org
}

function replaceWorkspace(
  session: DemoSession,
  org: Organization,
): DemoSession {
  return {
    ...session,
    organizations: session.organizations.map((current) =>
      current.id === org.id ? org : current,
    ),
  }
}

function pendingInvite(
  invite: Organization['invitations'][number],
  date: string,
) {
  return invite.status === 'Pending' && invite.expiry >= date
}

export function invitationEmailConflict(org: Organization, normalized: string) {
  if (org.members.some((member) => emailKey(member.email) === normalized))
    return 'This person is already a workspace member.'
  const date = today()
  if (
    org.invitations.some(
      (invite) =>
        emailKey(invite.email) === normalized && pendingInvite(invite, date),
    )
  )
    return 'This email address already has a pending invitation.'
}

export function createWorkspaceInvitation(
  session: DemoSession,
  orgId: string,
  email: string,
  role: Role,
): DemoSession {
  const org = requireWorkspace(session, orgId, true)
  const normalized = validatedEmail(email)
  const conflict = invitationEmailConflict(org, normalized)
  if (conflict) throw new Error(conflict)
  return replaceWorkspace(session, {
    ...org,
    invitations: [
      ...org.invitations,
      {
        id: crypto.randomUUID(),
        email: normalized,
        role: roleSchema.parse(role),
        status: 'Pending',
        expiry: dateFromNow(7),
      },
    ],
  })
}

export function revokeWorkspaceInvitation(
  session: DemoSession,
  orgId: string,
  id: string,
): DemoSession {
  const org = requireWorkspace(session, orgId, true)
  if (
    !org.invitations.some(
      (invite) => invite.id === id && pendingInvite(invite, today()),
    )
  )
    throw new Error('This invitation is no longer pending.')
  return replaceWorkspace(session, {
    ...org,
    invitations: org.invitations.filter((invite) => invite.id !== id),
  })
}

export function changeWorkspaceMember(
  session: DemoSession,
  orgId: string,
  id: string,
  role?: Role,
): DemoSession {
  const org = requireWorkspace(session, orgId, true)
  const member = org.members.find((item) => item.id === id)
  if (!member) throw new Error('This workspace member is no longer available.')
  const nextRole = role === undefined ? undefined : roleSchema.parse(role)
  if (member.role === nextRole) return session
  if (
    member.role === 'Owner' &&
    nextRole !== 'Owner' &&
    org.members.filter((item) => item.role === 'Owner').length === 1
  ) {
    throw new Error(
      nextRole
        ? 'The last owner cannot be demoted.'
        : 'The last owner cannot be removed.',
    )
  }
  const updated = replaceWorkspace(session, {
    ...org,
    members: nextRole
      ? org.members.map((item) =>
          item.id === id ? { ...item, role: nextRole } : item,
        )
      : org.members.filter((item) => item.id !== id),
  })
  if (emailKey(member.email) !== emailKey(session.profileEmail)) return updated
  return reconcileDemoSession(updated)
}

export function acceptWorkspaceInvitation(
  session: DemoSession,
  orgId: string,
  id: string,
  name: string,
): DemoSession {
  const org = session.organizations.find((item) => item.id === orgId)
  const invitation = org?.invitations.find((item) => item.id === id)
  const date = today()
  const profileName = name.trim()
  if (
    session.authenticated ||
    !org ||
    !invitation ||
    !profileName ||
    !pendingInvite(invitation, date)
  )
    throw new Error('This invitation is no longer available.')
  const email = validatedEmail(invitation.email)
  if (org.members.some((item) => emailKey(item.email) === email))
    throw new Error('This person is already a workspace member.')
  const updated = replaceWorkspace(session, {
    ...org,
    members: [
      ...org.members,
      {
        id: crypto.randomUUID(),
        name: profileName,
        email,
        role: invitation.role,
        joined: date,
      },
    ],
    invitations: org.invitations.map((item) =>
      item.id === id ? { ...item, status: 'Accepted' } : item,
    ),
  })
  return {
    ...updated,
    orgId,
    accessibleOrgIds: findDemoMemberships(updated.organizations, email).map(
      ({ org }) => org.id,
    ),
    profileName,
    profileEmail: email,
    role: invitation.role,
    authenticated: true,
  }
}

export function saveOrganizationSettings(
  session: DemoSession,
  orgId: string,
  name: string,
  description: string,
): DemoSession {
  const org = requireWorkspace(session, orgId, true)
  if (!name.trim()) throw new Error('Enter an organization name.')
  return replaceWorkspace(session, { ...org, name: name.trim(), description })
}

export function profileEmailConflict(session: DemoSession, email: string) {
  const previous = emailKey(session.profileEmail)
  const profileEmail = emailKey(email)
  if (previous === profileEmail) return
  if (findDemoMemberships(session.organizations, profileEmail).length) {
    return 'This email address already belongs to another demo account.'
  }
  const date = today()
  const conflict = findDemoMemberships(session.organizations, previous).some(
    ({ org }) =>
      org.invitations.some(
        (invite) =>
          emailKey(invite.email) === profileEmail &&
          pendingInvite(invite, date),
      ),
  )
  if (conflict)
    return 'This email address has a pending invitation in one of your workspaces.'
}

export function saveProfileSettings(
  session: DemoSession,
  orgId: string,
  previousEmail: string,
  name: string,
  email: string,
): DemoSession {
  requireWorkspace(session, orgId)
  const previous = emailKey(session.profileEmail)
  if (previous !== emailKey(previousEmail))
    throw new Error('This profile is no longer available.')
  const profileName = name.trim()
  if (!profileName) throw new Error('Enter your name.')
  const profileEmail = validatedEmail(email)
  const emailConflict = profileEmailConflict(session, profileEmail)
  if (emailConflict) throw new Error(emailConflict)
  return {
    ...session,
    profileName,
    profileEmail,
    organizations: session.organizations.map((org) => ({
      ...org,
      members: org.members.map((member) =>
        emailKey(member.email) === previous
          ? { ...member, name: profileName, email: profileEmail }
          : member,
      ),
    })),
  }
}
