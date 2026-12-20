import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authUserSchema,
  loginRequestSchema,
  organizationMemberSchema,
  registerRequestSchema,
  requestRegistrationEmailSchema,
  updateMembershipRoleRequestSchema,
  updateOrganizationRequestSchema,
} from '@pactly/contracts'

test('member responses can display a legacy profile while auth still requires an email address', () => {
  const id = 'b4108fdb-2d53-487f-a6e8-51a582f2ccf0'
  const user = { id, email: 'retained-profile', name: 'Legacy member' }
  const profile = {
    id,
    user,
    role: 'viewer',
    joinedAt: '2026-12-20T12:00:00.000Z',
  }
  assert.deepEqual(organizationMemberSchema.parse(profile), profile)
  assert.equal(authUserSchema.safeParse(user).success, false)
  assert.equal(
    requestRegistrationEmailSchema.safeParse({ email: user.email }).success,
    false,
  )
  const credentials = { email: user.email, password: 'valid fixture password' }
  assert.equal(loginRequestSchema.safeParse(credentials).success, false)
  assert.equal(
    registerRequestSchema.safeParse({
      ...credentials,
      token: 'a'.repeat(64),
      name: user.name,
      organization: { name: 'Fixture' },
    }).success,
    false,
  )
})

test('organization settings accept partial updates and allow clearing the description', () => {
  assert.deepEqual(
    updateOrganizationRequestSchema.parse({ name: '  Pactly  ' }),
    { name: 'Pactly' },
  )
  assert.deepEqual(
    updateOrganizationRequestSchema.parse({ description: null }),
    { description: null },
  )
  for (const input of [
    {},
    { name: ' ' },
    { name: 'Pactly', deletedAt: null },
  ]) {
    assert.equal(
      updateOrganizationRequestSchema.safeParse(input).success,
      false,
    )
  }
})

test('membership role changes accept only supported roles and no client authority', () => {
  for (const role of ['owner', 'editor', 'viewer']) {
    assert.deepEqual(updateMembershipRoleRequestSchema.parse({ role }), {
      role,
    })
  }
  for (const input of [
    { role: 'admin' },
    { role: 'owner', userId: 'untrusted' },
  ]) {
    assert.equal(
      updateMembershipRoleRequestSchema.safeParse(input).success,
      false,
    )
  }
})
