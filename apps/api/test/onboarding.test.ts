import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createOrganizationRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
} from '@pactly/contracts'

test('registration and login share email normalization and preserve passwords', () => {
  const password = ' Password with spaces '
  const input = { email: ' OWNER@Example.COM ', password }
  const result = registerRequestSchema.parse({
    ...input,
    name: ' Owner ',
    organization: { name: ' Workspace ' },
  })
  assert.deepEqual(loginRequestSchema.parse(input), {
    email: result.email,
    password,
  })
  assert.equal(result.email, 'owner@example.com')
  assert.equal(result.name, 'Owner')
  assert.equal(result.organization.name, 'Workspace')
})

test('onboarding rejects weak passwords, empty organization names and client authority', () => {
  const base = {
    email: 'owner@example.com',
    name: 'Owner',
    organization: { name: 'Workspace' },
  }
  assert.equal(
    registerRequestSchema.safeParse({ ...base, password: 'short' }).success,
    false,
  )
  assert.equal(
    createOrganizationRequestSchema.safeParse({ name: '   ' }).success,
    false,
  )
  assert.equal(
    createOrganizationRequestSchema.safeParse({
      name: 'Workspace',
      role: 'owner',
    }).success,
    false,
  )
  assert.equal(
    registerRequestSchema.safeParse({
      ...base,
      password: 'a sufficiently long password',
      organization: { name: 'Workspace', userId: 'untrusted' },
    }).success,
    false,
  )
})
