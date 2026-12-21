import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSessionClient } from '../features/auth/session-client'
import { ApiError, createApiClient } from '../lib/api-client'

const alice = {
  id: 'd41e1f07-c476-42f2-8e45-521e759d88b1',
  name: 'Alice',
  email: 'alice@example.test',
}
const bob = {
  id: 'b748ff8f-0eff-4404-9662-e7311fd3b8ac',
  name: 'Bob',
  email: 'bob@example.test',
}

function fixture() {
  let marker: string | null = 'initial-session'
  let tail = Promise.resolve()
  let revision = 0
  let user = alice
  let valid = false
  let refreshFails = false
  let refreshExpired = false
  let logoutFails = false
  let refreshes = 0
  let writes = 0

  const api = createApiClient('http://localhost:4001', async (url, init) => {
    switch (new URL(String(url)).pathname) {
      case '/auth/me':
        return valid
          ? Response.json({ user })
          : Response.json({ error: 'Expired session' }, { status: 401 })
      case '/auth/refresh':
        refreshes++
        if (refreshFails) throw new Error('Response lost')
        if (refreshExpired)
          return Response.json({ error: 'Expired session' }, { status: 401 })
        valid = true
        return Response.json({ user })
      case '/auth/login':
        assert.equal(init?.method, 'POST')
        valid = true
        user = bob
        return Response.json({ user })
      case '/auth/logout':
        if (logoutFails) throw new Error('Response lost')
        valid = false
        return Response.json({ success: true })
      case '/organizations':
        if (init?.method === 'POST') {
          writes++
          return Response.json({
            organization: {
              id: bob.id,
              name: 'Example',
              description: null,
              role: 'owner',
            },
          })
        }
        return Response.json({ organizations: [] })
      default:
        throw new Error('Unexpected URL')
    }
  })
  const boundary = {
    read: () => marker,
    write: (value: string) => {
      marker = value
    },
    revision: () => `revision-${++revision}`,
    lock<T>(run: () => Promise<T>) {
      const result = tail.then(run)
      tail = result.then(
        () => {},
        () => {},
      )
      return result
    },
  }
  return {
    first: createSessionClient(api, boundary),
    second: createSessionClient(api, boundary),
    failRefresh: () => {
      refreshFails = true
    },
    expireRefresh: () => {
      refreshExpired = true
    },
    failLogout: (enabled: boolean) => {
      logoutFails = enabled
    },
    refreshes: () => refreshes,
    writes: () => writes,
    boundary,
  }
}

test('waiting tabs recheck the access cookie and rotate only once', async () => {
  const { first, second, refreshes } = fixture()
  const accounts = await Promise.all([
    first.restore(),
    second.restore(),
    first.restore(),
  ])
  assert.equal(refreshes(), 1)
  assert.deepEqual(
    accounts.map((item) => item?.user.id),
    [alice.id, alice.id, alice.id],
  )
  assert.deepEqual(
    accounts.map((item) => item?.revision),
    Array(3).fill('initial-session'),
  )
})

test('an uncertain refresh blocks waiting tabs and reloads until explicit sign-in', async () => {
  const { first, second, failRefresh, refreshes, boundary } = fixture()
  failRefresh()
  assert.deepEqual(await Promise.all([first.restore(), second.restore()]), [
    null,
    null,
  ])
  assert.equal(boundary.read(), 'reauthenticate')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 1)
  await first.login({ email: bob.email, password: 'fixture password' })
  assert.equal((await second.restore())?.user.id, bob.id)
})

test('a crash during rotation needs explicit sign-in even when a cookie may have been set', async () => {
  const { first, second, refreshes, boundary } = fixture()
  boundary.write('refreshing')
  assert.equal(await first.restore(), null)
  assert.equal(boundary.read(), 'reauthenticate')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 0)
})

test('an expired session stops refresh attempts across tabs', async () => {
  const { first, second, expireRefresh, refreshes, boundary } = fixture()
  expireRefresh()
  assert.deepEqual(await Promise.all([first.restore(), second.restore()]), [
    null,
    null,
  ])
  assert.equal(boundary.read(), 'expired')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 1)
})

test('switching accounts invalidates stale organization writes and logout actions', async () => {
  const { first, second, writes } = fixture()
  const stale = await second.restore()
  assert(stale)
  await first.login({ email: bob.email, password: 'fixture password' })
  await assert.rejects(
    second.createOrganization(stale, 'Old tab'),
    /session changed/,
  )
  await assert.rejects(second.logout(stale.revision), /session changed/)
  const active = await second.restore()
  assert(active)
  assert.equal(active.user.id, bob.id)
  assert.equal(writes(), 0)
  assert.equal(
    (await second.createOrganization(active, 'Example')).role,
    'owner',
  )
  await first.logout(active.revision)
  assert.equal(await second.restore(), null)
})

test('an uncertain logout hides the account until a deliberate retry', async () => {
  const { first, second, failLogout, boundary, refreshes } = fixture()
  const active = await first.restore()
  assert(active)
  failLogout(true)
  await assert.rejects(first.logout(active.revision))
  assert.equal(boundary.read(), 'logout-failed')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 1)
  failLogout(false)
  await first.logout('logout-failed')
  assert.equal(boundary.read(), 'signed-out')
})

test('the API uses credentialed requests, adds CSRF to writes, and reports throttling', async () => {
  const api = createApiClient('http://localhost:4001', async (url, request) => {
    assert.equal(url, 'http://localhost:4001/auth/register/request')
    assert.equal(request?.credentials, 'include')
    assert.equal(request?.redirect, 'error')
    assert.equal(new Headers(request?.headers).get('X-Pactly-CSRF'), '1')
    assert.deepEqual(JSON.parse(String(request?.body)), { email: alice.email })
    return Response.json(
      { error: 'Too many requests' },
      {
        status: 429,
        headers: { 'Retry-After': '30' },
      },
    )
  })
  await assert.rejects(
    api.requestCode({ email: alice.email.toUpperCase() }),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 429 &&
      error.retryAfter === 30,
  )
  const malformed = createApiClient('http://localhost:4001', async () =>
    Response.json({ user: {} }),
  )
  await assert.rejects(malformed.me(), /unexpected response/)
  assert.throws(
    () => createApiClient('http://api.example.test'),
    /HTTPS API origin/,
  )
  assert.throws(
    () => createApiClient('https://api.example.test/api'),
    /HTTPS API origin/,
  )
})
