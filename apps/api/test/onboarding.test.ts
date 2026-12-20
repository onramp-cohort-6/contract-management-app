import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createOrganizationRequestSchema,
  loginRequestSchema,
  requestRegistrationEmailSchema,
  registerRequestSchema,
} from '@pactly/contracts'
import { readSmtpEnv } from '../src/config/env.js'

test('registration and login share email normalization and preserve passwords', () => {
  const password = ' Password with spaces '
  const input = { email: ' OWNER@Example.COM ', password }
  const result = registerRequestSchema.parse({
    ...input,
    token: 'a'.repeat(64),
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
    token: 'a'.repeat(64),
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

test('only an email is accepted until the recipient submits a registration code', () => {
  assert.deepEqual(
    requestRegistrationEmailSchema.parse({ email: ' OWNER@Example.com ' }),
    {
      email: 'owner@example.com',
    },
  )
  assert.equal(
    requestRegistrationEmailSchema.safeParse({
      email: 'owner@example.com',
      password: 'an attacker supplied password',
    }).success,
    false,
  )
  assert.equal(
    registerRequestSchema.safeParse({
      email: 'owner@example.com',
      name: 'Owner',
      password: 'a sufficiently long password',
      organization: { name: 'Workspace' },
    }).success,
    false,
  )
})

test('SMTP defaults to local Mailpit and requires TLS for production or remote delivery', () => {
  assert.equal(readSmtpEnv({}).port, 1025)
  assert.throws(
    () => readSmtpEnv({ SMTP_HOST: 'mail.example.com' }),
    /SMTP_SECURITY/,
  )
  assert.throws(() => readSmtpEnv({ NODE_ENV: 'production' }), /SMTP_HOST/)
  const production = {
    NODE_ENV: 'production',
    SMTP_HOST: 'mail.example.com',
    SMTP_FROM: 'accounts@example.com',
  }
  assert.throws(
    () => readSmtpEnv({ ...production, SMTP_SECURITY: 'none' }),
    /SMTP_SECURITY/,
  )
  assert.throws(
    () => readSmtpEnv({ ...production, SMTP_USER: 'account' }),
    /SMTP_PASSWORD/,
  )
  assert.equal(readSmtpEnv(production).requireTLS, true)
  assert.equal(
    readSmtpEnv({ ...production, SMTP_SECURITY: 'tls' }).secure,
    true,
  )
})
