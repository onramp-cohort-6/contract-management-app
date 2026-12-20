import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  acceptInvitationRequestSchema,
  createInvitationRequestSchema,
  registerFromInvitationRequestSchema,
} from '@pactly/contracts'
import { invitationStatus } from '../src/organizations/invitation-service.js'

test('invitation requests normalize recipients and accept only organization roles', () => {
  for (const role of ['owner', 'editor', 'viewer']) {
    assert.deepEqual(
      createInvitationRequestSchema.parse({
        email: ' USER@Example.COM ',
        role,
      }),
      {
        email: 'user@example.com',
        role,
      },
    )
  }
  assert.equal(
    createInvitationRequestSchema.safeParse({
      email: 'user@example.com',
      role: 'admin',
    }).success,
    false,
  )
})

test('redemption accepts a token and prevents the recipient from supplying identity or role', () => {
  const token = 'a'.repeat(64)
  assert.equal(
    acceptInvitationRequestSchema.safeParse({ token: 'short' }).success,
    false,
  )
  assert.equal(
    acceptInvitationRequestSchema.safeParse({ token, role: 'owner' }).success,
    false,
  )
  const input = { token, name: 'Member', password: 'a long test password' }
  assert.deepEqual(registerFromInvitationRequestSchema.parse(input), input)
  assert.equal(
    registerFromInvitationRequestSchema.safeParse({
      ...input,
      email: 'other@example.com',
    }).success,
    false,
  )
})

test('invitation status is derived from timestamps including expiry at the deadline', () => {
  const expiresAt = new Date('2026-12-27T12:00:00Z')
  const invitation = { expiresAt, acceptedAt: null, revokedAt: null }
  assert.equal(
    invitationStatus(invitation, new Date(expiresAt.getTime() - 1)),
    'pending',
  )
  assert.equal(invitationStatus(invitation, expiresAt), 'expired')
  assert.equal(
    invitationStatus({ ...invitation, acceptedAt: new Date(0) }, expiresAt),
    'accepted',
  )
  assert.equal(
    invitationStatus({ ...invitation, revokedAt: new Date(0) }, expiresAt),
    'revoked',
  )
})
