import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuthScreen } from '../features/auth/components/auth-screen'
import { organizationCreationDestination } from '../features/workspace/components/server-workspace'
import {
  findDemoMemberships,
  initialDemoSession,
  parseDemoSession,
  permittedRolePreviews,
  signInDemoMember,
} from '../features/workspace/demo-session'

test('demo login labels its password for browser autocomplete', () => {
  const markup = renderToStaticMarkup(
    createElement(AuthScreen, {
      organizations: [],
      onLogin: () => {},
      onRegister: () => {},
      onAccept: () => false,
    }),
  )
  assert.match(
    markup,
    /<input(?=[^>]*id="password")[^>]*autocomplete="current-password"/i,
  )
})

test('role previews are capped by membership and legacy session grants are reconciled', () => {
  const [first, second] = initialDemoSession.organizations
  const editor = first.members.find((member) => member.role === 'Editor')
  assert.ok(editor)
  const restored = parseDemoSession({
    ...initialDemoSession,
    profileEmail: editor.email,
    role: 'Owner',
    accessibleOrgIds: [first.id, second.id],
  })
  assert.equal(restored?.role, 'Editor')
  assert.deepEqual(restored?.accessibleOrgIds, [first.id])
  assert.deepEqual(permittedRolePreviews('Editor'), ['Editor', 'Viewer'])
  assert.deepEqual(permittedRolePreviews('Viewer'), ['Viewer'])
  assert.throws(
    () => signInDemoMember(initialDemoSession, 'unknown@example.test'),
    /current demo member/,
  )
})

test('demo membership lookup includes all matching organizations in updated data', () => {
  const [existing, unrelated] = initialDemoSession.organizations
  const member = existing.members[0]
  const newOrganization = {
    ...unrelated,
    id: 'new-workspace',
    members: [{ ...member, email: member.email.toUpperCase() }],
  }
  const organizations = [existing, unrelated, newOrganization]

  assert.deepEqual(
    findDemoMemberships(organizations, `  ${member.email.toUpperCase()}  `).map(
      ({ org }) => org.id,
    ),
    [existing.id, newOrganization.id],
  )
  assert.deepEqual(
    findDemoMemberships(organizations, 'unknown@example.test'),
    [],
  )
})

test('organization creation redirects only if the original route is still open', () => {
  const original = 'http://localhost:4000/members'
  assert.equal(
    organizationCreationDestination(original, new URL(original)),
    '/dashboard',
  )
  assert.equal(
    organizationCreationDestination(original, new URL('/contracts', original)),
    undefined,
  )
  assert.equal(
    organizationCreationDestination(
      original,
      new URL('?tab=invited', original),
    ),
    undefined,
  )
  const dashboard = new URL('/dashboard', original)
  assert.equal(
    organizationCreationDestination(dashboard.href, dashboard),
    undefined,
  )
})
