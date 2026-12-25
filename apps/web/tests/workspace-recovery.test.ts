import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import {
  createOrganization,
  readOrganizationIntent,
} from '../features/workspace/organization-creation'
import {
  dismissInvitationAttempt,
  readInvitationAttempt,
  settleInvitationAttempt,
  subscribeToInvitationAttempt,
} from '../features/members/invitation-attempt'
import { ApiError } from '../lib/api-client'

function storage(t: TestContext) {
  const entries = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'sessionStorage'))
  return entries
}
test('unreadable attempts remain intact and block new organization writes', async (t) => {
  const entries = storage(t)
  for (const raw of ['', '{', '{}']) {
    entries.set('org', raw)
    entries.set('invite', raw)
    assert.equal(readInvitationAttempt('invite'), 'unreadable')
    await assert.rejects(
      createOrganization(
        'org',
        'New',
        undefined,
        async () => assert.fail(),
        () => {},
      ),
      /could not be read/,
    )
    assert.equal(entries.get('org'), raw)
    assert.equal(entries.get('invite'), raw)
  }
  t.mock.method(sessionStorage, 'getItem', () => {
    throw new Error()
  })
  assert.equal(readInvitationAttempt('invite'), 'unreadable')
  assert.throws(() => readOrganizationIntent('org'), /could not be read/)
})
test('creation retries use the original ID and only release their own intent', async (t) => {
  const entries = storage(t)
  const key = 'org'
  await assert.rejects(
    createOrganization(
      key,
      'First',
      undefined,
      async () => {
        throw new Error('lost')
      },
      () => {},
    ),
    /lost/,
  )
  const first = readOrganizationIntent(key)!
  await assert.rejects(
    createOrganization(
      key,
      'New',
      undefined,
      async () => assert.fail(),
      () => {},
    ),
    /Reopen/,
  )
  for (const terminal of [false, true]) {
    entries.set(key, JSON.stringify(first))
    const newer = { name: 'Second', requestId: randomUUID() }
    const result = createOrganization(
      key,
      first.name,
      first,
      async (input) => {
        assert.deepEqual(input, first)
        entries.set(key, JSON.stringify(newer))
        if (terminal)
          throw new ApiError(
            'gone',
            404,
            undefined,
            'organization_creation_unavailable',
          )
        return 'id'
      },
      () => {},
    )
    if (terminal) await assert.rejects(result, /gone/)
    else await result
    assert.deepEqual(readOrganizationIntent(key), newer)
  }
  const next = readOrganizationIntent(key)!
  await createOrganization(
    key,
    next.name,
    next,
    async () => 'id',
    () => {},
  )
  assert.equal(entries.size, 0)
})

test('retrying a failed dismissal clears only the dismissal error', (t) => {
  const entries = storage(t)
  entries.set('invite', '{')
  let error = ''
  const dismiss = () =>
    dismissInvitationAttempt(
      () => sessionStorage.removeItem('invite'),
      (update) => {
        error = update(error)
      },
    )
  const failure = t.mock.method(sessionStorage, 'removeItem', () => {
    throw new Error()
  })
  dismiss()
  assert.match(error, /could not dismiss/)
  assert.equal(readInvitationAttempt('invite'), 'unreadable')
  failure.mock.restore()
  dismiss()
  assert.equal(error, '')
  assert.equal(readInvitationAttempt('invite'), undefined)
  error = 'Member update failed'
  dismiss()
  assert.equal(error, 'Member update failed')
})

test('a definite invitation outcome settles only its own attempt and ambiguity preserves it', (t) => {
  const entries = storage(t)
  const key = 'invite'
  const attempt = JSON.stringify({
    id: randomUUID(),
    email: 'invite@example.test',
    role: 'editor',
    previousIds: [],
  })
  entries.set(key, attempt)
  assert.equal(
    settleInvitationAttempt(key, attempt, new ApiError('Lost response')),
    false,
  )
  assert.equal(
    settleInvitationAttempt(key, attempt, new ApiError('Server error', 500)),
    false,
  )
  assert.equal(entries.get(key), attempt)
  const newer = JSON.stringify({ ...JSON.parse(attempt), id: randomUUID() })
  entries.set(key, newer)
  assert.equal(settleInvitationAttempt(key, attempt), false)
  assert.equal(
    settleInvitationAttempt(key, attempt, new ApiError('Denied', 403)),
    false,
  )
  assert.equal(entries.get(key), newer)
  assert.equal(
    settleInvitationAttempt(key, newer, new ApiError('Denied', 403)),
    true,
  )
  entries.set(key, attempt)
  assert.equal(settleInvitationAttempt(key, attempt), true)
  assert.equal(entries.has(key), false)
})

test('subscription rereads after mount and follows only its own settlement', (t) => {
  const entries = storage(t)
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: new EventTarget(),
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'window'))
  const attempt = JSON.stringify({
    id: randomUUID(),
    email: 'invite@example.test',
    role: 'editor',
    previousIds: [],
  })
  entries.set('a', attempt)
  assert.ok(readInvitationAttempt('a'))
  settleInvitationAttempt('a', attempt)
  const seen: unknown[] = []
  t.after(subscribeToInvitationAttempt('a', (next) => seen.push(next)))
  assert.deepEqual(seen, [undefined])
  entries.set('b', attempt)
  settleInvitationAttempt('b', attempt)
  assert.deepEqual(seen, [undefined])
  entries.set('a', attempt)
  settleInvitationAttempt('a', attempt)
  assert.deepEqual(seen, [undefined, undefined])
})
