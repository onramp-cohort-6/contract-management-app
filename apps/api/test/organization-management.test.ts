import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  updateMembershipRoleRequestSchema,
  updateOrganizationRequestSchema,
} from '@pactly/contracts'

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
