import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  initialDemoSession,
  parseDemoSession,
  signInDemoMember,
} from '../features/workspace/demo-session'
import { withMembershipRole } from './fixtures/demo-membership'
import {
  acceptWorkspaceInvitation,
  changeWorkspaceMember,
  createWorkspaceInvitation,
  managedWorkspace,
  revokeWorkspaceInvitation,
  saveOrganizationSettings,
  saveProfileSettings,
} from '../features/workspace/workspace-management'

const [first, second] = initialDemoSession.organizations
const session = initialDemoSession
const owner = first.members.find((member) => member.role === 'Owner')!
const colleague = first.members.find((member) => member.role !== 'Owner')!

test('workspace mutations require the active workspace and owner role', () => {
  assert.throws(
    () =>
      createWorkspaceInvitation(
        withMembershipRole(session, 'Editor'),
        first.id,
        'new@example.test',
        'Viewer',
      ),
    /Only owners/,
  )
  assert.throws(
    () =>
      revokeWorkspaceInvitation(
        withMembershipRole(session, 'Viewer'),
        first.id,
        'any',
      ),
    /Only owners/,
  )
  assert.throws(
    () => changeWorkspaceMember(session, second.id, owner.id, 'Viewer'),
    /no longer available/,
  )
  assert.throws(
    () =>
      saveOrganizationSettings(
        { ...session, authenticated: false },
        first.id,
        'New name',
        '',
      ),
    /no longer available/,
  )
  assert.equal(
    managedWorkspace({ ...session, accessibleOrgIds: [] }, first.id),
    undefined,
  )
})

test('last owner is protected and the active role changes in the same snapshot as its membership', () => {
  assert.throws(
    () => changeWorkspaceMember(session, first.id, owner.id),
    /last owner/,
  )
  assert.throws(
    () => changeWorkspaceMember(session, first.id, owner.id, 'Viewer'),
    /last owner/,
  )
  const promoted = changeWorkspaceMember(
    session,
    first.id,
    colleague.id,
    'Owner',
  )
  const demoted = changeWorkspaceMember(promoted, first.id, owner.id, 'Editor')
  assert.equal(demoted.role, 'Editor')
  assert.equal(
    managedWorkspace(demoted, first.id)?.members.find((m) => m.id === owner.id)
      ?.role,
    'Editor',
  )
  const removed = changeWorkspaceMember(promoted, first.id, owner.id)
  assert.ok(!removed.accessibleOrgIds.includes(first.id))
  assert.equal(removed.authenticated, false)
  assert.ok(!removed.organizations[0].members.some((m) => m.id === owner.id))
  assert.throws(
    () => signInDemoMember(removed, owner.email),
    /current demo member/,
  )
  const restored = parseDemoSession({
    ...removed,
    role: 'Owner',
    accessibleOrgIds: [first.id, second.id],
    authenticated: true,
  })
  assert.equal(restored?.authenticated, false)
  assert.deepEqual(restored?.accessibleOrgIds, [])
  assert.equal(
    restored?.organizations[0].members.some((m) => m.id === owner.id),
    false,
  )
  const signedIn = signInDemoMember(removed, colleague.email)
  assert.equal(signedIn.profileEmail, colleague.email)
  assert.deepEqual(signedIn.accessibleOrgIds, [first.id])
  assert.equal(session.role, 'Owner')
})

test('invitations reject invalid emails, duplicate pending invitations and existing memberships', () => {
  assert.throws(
    () => createWorkspaceInvitation(session, first.id, 'bad', 'Viewer'),
    /valid email/,
  )
  assert.throws(
    () =>
      createWorkspaceInvitation(
        session,
        first.id,
        owner.email.toUpperCase(),
        'Viewer',
      ),
    /already a workspace member/,
  )
  const invited = createWorkspaceInvitation(
    session,
    first.id,
    ' New@Example.test ',
    'Viewer',
  )
  const invitation = invited.organizations[0].invitations.at(-1)!
  assert.equal(invitation.email, 'new@example.test')
  assert.throws(
    () =>
      createWorkspaceInvitation(
        invited,
        first.id,
        'NEW@example.test',
        'Editor',
      ),
    /already has a pending/,
  )
  const revoked = revokeWorkspaceInvitation(invited, first.id, invitation.id)
  assert.throws(
    () =>
      acceptWorkspaceInvitation(
        { ...revoked, authenticated: false },
        first.id,
        invitation.id,
        'New Member',
      ),
    /no longer available/,
  )
})

test('invitation acceptance adds one membership, preserves existing access, and refuses replay', () => {
  const existing = second.members[0]
  const invited = createWorkspaceInvitation(
    session,
    first.id,
    existing.email,
    'Editor',
  )
  const invite = invited.organizations[0].invitations.at(-1)!
  const accepted = acceptWorkspaceInvitation(
    { ...invited, authenticated: false },
    first.id,
    invite.id,
    ' New Member ',
  )
  assert.deepEqual(accepted.accessibleOrgIds, [first.id, second.id])
  assert.equal(accepted.role, 'Editor')
  assert.equal(accepted.organizations[0].members.at(-1)?.name, 'New Member')
  assert.equal(accepted.organizations[0].invitations.at(-1)?.status, 'Accepted')
  assert.throws(
    () =>
      acceptWorkspaceInvitation(
        { ...accepted, authenticated: false },
        first.id,
        invite.id,
        'Again',
      ),
    /no longer available/,
  )
  const duplicate = {
    ...accepted,
    authenticated: false,
    organizations: [
      { ...accepted.organizations[0], invitations: [invite] },
      second,
    ],
  }
  assert.throws(
    () => acceptWorkspaceInvitation(duplicate, first.id, invite.id, 'Again'),
    /already a workspace member/,
  )
})

test('settings validate input and update a profile across memberships without changing other people', () => {
  assert.throws(
    () =>
      saveOrganizationSettings(
        withMembershipRole(session, 'Editor'),
        first.id,
        'Name',
        '',
      ),
    /Only owners/,
  )
  assert.throws(
    () => saveOrganizationSettings(session, first.id, ' ', ''),
    /organization name/,
  )
  const organization = saveOrganizationSettings(
    session,
    first.id,
    ' Renamed ',
    'Description',
  )
  assert.equal(organization.organizations[0].name, 'Renamed')
  assert.equal(organization.organizations[0].contracts, first.contracts)
  assert.equal(organization.organizations[0].templates, first.templates)
  assert.throws(
    () =>
      saveProfileSettings(
        session,
        first.id,
        owner.email,
        'New Name',
        colleague.email.toUpperCase(),
      ),
    /already belongs/,
  )
  assert.throws(
    () =>
      saveProfileSettings(
        session,
        first.id,
        'stale@example.test',
        'New Name',
        'new@example.test',
      ),
    /profile is no longer available/,
  )
  const multi = {
    ...session,
    role: 'Viewer' as const,
    organizations: [
      first,
      {
        ...second,
        members: [...second.members, { ...owner, role: 'Viewer' as const }],
      },
    ],
  }
  const profile = saveProfileSettings(
    multi,
    first.id,
    owner.email,
    ' Updated name ',
    ' New@Example.test ',
  )
  assert.equal(profile.profileEmail, 'new@example.test')
  assert.equal(profile.profileName, 'Updated name')
  assert.deepEqual(
    profile.organizations.map(
      (org) => org.members.find((m) => m.email === profile.profileEmail)?.role,
    ),
    ['Owner', 'Viewer'],
  )
  assert.equal(
    profile.organizations[0].members.find((m) => m.id === colleague.id),
    colleague,
  )
})

test('email changes refuse live invitations in any workspace where the profile has a membership', () => {
  const email = 'pending@example.test'
  const invite = {
    id: 'email-conflict',
    email,
    status: 'Pending' as const,
    expiry: '2099-01-01',
    role: 'Owner' as const,
  }
  const other = { ...second, invitations: [...second.invitations, invite] }
  const unrelated = { ...session, organizations: [first, other] }
  assert.equal(
    saveProfileSettings(unrelated, first.id, owner.email, owner.name, email)
      .profileEmail,
    email,
  )
  const related = {
    ...session,
    organizations: [first, { ...other, members: [...other.members, owner] }],
  }
  assert.throws(
    () =>
      saveProfileSettings(
        related,
        first.id,
        owner.email,
        owner.name,
        email.toUpperCase(),
      ),
    /pending invitation/,
  )
  const expired = {
    ...related,
    organizations: [
      first,
      {
        ...related.organizations[1],
        invitations: [{ ...invite, expiry: '2000-01-01' }],
      },
    ],
  }
  assert.equal(
    saveProfileSettings(expired, first.id, owner.email, owner.name, email)
      .profileEmail,
    email,
  )
})
