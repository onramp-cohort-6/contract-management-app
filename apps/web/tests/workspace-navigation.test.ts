import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuthScreen } from '../features/auth/components/auth-screen'
import {
  findDemoMemberships,
  initialDemoSession,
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
