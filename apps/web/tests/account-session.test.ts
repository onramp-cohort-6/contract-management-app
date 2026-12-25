import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import {
  rosterOptions,
  invitationOptions,
} from '../features/members/member-queries'
import { listOptions, tagOptions } from '../features/contracts/account-queries'
import { readContractQuery } from '../features/contracts/contract-query'
import {
  AccountSessionChangedError,
  type AccountRequest,
  createSessionClient,
} from '../features/auth/session-client'
import {
  ApiError,
  createApiClient,
  isTerminalOrganizationCreationError,
} from '../lib/api-client'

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
const initialRevision = randomUUID()
const initialSessionId = randomUUID()
const intent = { name: 'Example', requestId: randomUUID() }

function fixture() {
  let marker = JSON.stringify({
    kind: 'active',
    revision: initialRevision,
    sessionId: initialSessionId,
  })
  let tail = Promise.resolve()
  let user = alice
  let sessionId = initialSessionId
  let valid = false
  let refreshFails = false
  let refreshExpired = false
  let logoutFails = false
  let loseLogin = false
  let refreshes = 0
  let writes = 0
  const logoutRequests: string[] = []

  const api = createApiClient('http://localhost:4001', async (url, init) => {
    switch (new URL(String(url)).pathname) {
      case '/auth/me':
        return valid
          ? Response.json({ user, sessionId })
          : Response.json({ error: 'Expired session' }, { status: 401 })
      case '/auth/refresh':
        refreshes++
        if (refreshFails) throw new Error('Response lost')
        if (refreshExpired)
          return Response.json({ error: 'Expired session' }, { status: 401 })
        valid = true
        return Response.json({ user, sessionId })
      case '/auth/login':
        assert.equal(init?.method, 'POST')
        if (JSON.parse(String(init.body)).password === 'wrong')
          return Response.json(
            { error: 'Invalid email or password' },
            { status: 401 },
          )
        valid = true
        user = bob
        sessionId = randomUUID()
        return Response.json(loseLogin ? {} : { user, sessionId })
      case '/auth/logout': {
        const expected = JSON.parse(String(init?.body)).sessionId
        logoutRequests.push(expected)
        if (expected !== sessionId)
          return Response.json(
            {
              error: 'The browser session changed',
              code: 'logout_session_mismatch',
            },
            { status: 409 },
          )
        if (logoutFails) throw new Error('Response lost')
        valid = false
        return Response.json({ success: true })
      }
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
    revision: randomUUID,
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
    api,
    first: createSessionClient(api, boundary),
    second: createSessionClient(api, boundary),
    failRefresh: () => {
      refreshFails = true
    },
    expireRefresh: () => {
      refreshExpired = true
    },
    expireAccess: () => {
      valid = false
    },
    failLogout: (enabled: boolean) => {
      logoutFails = enabled
    },
    loseLoginResponse: () => {
      loseLogin = true
    },
    logoutRequests,
    refreshes: () => refreshes,
    writes: () => writes,
    boundary,
  }
}

test('superseded contract reads skip tags after validation while logout waits for the active read', async (t) => {
  const { api, first, second, logoutRequests } = fixture()
  const account = await first.restore()
  assert(account)
  const started = Promise.withResolvers<void>()
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof api.contracts>>>()
  const me = t.mock.method(api, 'me')
  const list = t.mock.method(api, 'contracts', () => {
    started.resolve()
    return pending.promise
  })
  const tags = t.mock.method(api, 'tags', async () => ({ tags: [] }))
  const scope = {
    userId: account.user.id,
    revision: account.revision,
    organizationId: randomUUID(),
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const request: AccountRequest = (run) => first.withAccount(account, run)
  const active = client.fetchQuery(
    listOptions(scope, request, readContractQuery(new URLSearchParams())),
  )
  await started.promise
  const queued = client
    .fetchQuery(tagOptions(scope, request))
    .catch(() => undefined)
  const logout = second.logout(account)
  await client.cancelQueries({ queryKey: tagOptions(scope, request).queryKey })
  assert.equal(second.state()?.kind, 'active')
  assert.deepEqual(logoutRequests, [])
  pending.resolve({ contracts: [], total: 0, page: 1, pageSize: 8 })
  await active
  assert.equal(await queued, undefined)
  await logout
  assert.equal(me.mock.callCount(), 2)
  assert.equal(list.mock.callCount(), 1)
  assert.equal(tags.mock.callCount(), 0)
  assert.deepEqual(logoutRequests, [account.sessionId])
  assert.equal(first.state()?.kind, 'signed-out')
})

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
    Array(3).fill(initialRevision),
  )
})

test('an uncertain refresh blocks waiting tabs and reloads until explicit sign-in', async () => {
  const { first, second, failRefresh, refreshes } = fixture()
  failRefresh()
  assert.deepEqual(await Promise.all([first.restore(), second.restore()]), [
    null,
    null,
  ])
  assert.equal(first.state()?.kind, 'reauthenticate')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 1)
  await first.login({ email: bob.email, password: 'fixture password' })
  assert.equal((await second.restore())?.user.id, bob.id)
})

test('a crash during rotation needs explicit sign-in even when a cookie may have been set', async () => {
  const { first, second, refreshes, boundary } = fixture()
  boundary.write(JSON.stringify({ kind: 'refresh' }))
  assert.equal(await first.restore(), null)
  assert.equal(first.state()?.kind, 'reauthenticate')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 0)
})

test('an expired session stops refresh attempts across tabs', async () => {
  const { first, second, expireRefresh, refreshes } = fixture()
  expireRefresh()
  assert.deepEqual(await Promise.all([first.restore(), second.restore()]), [
    null,
    null,
  ])
  assert.equal(first.state()?.kind, 'expired')
  assert.equal(await second.restore(), null)
  assert.equal(refreshes(), 1)
})

test('account operations distinguish session expiry from ordinary request errors', async () => {
  const { first, expireAccess, expireRefresh } = fixture()
  const account = await first.restore()
  assert(account)
  const ordinary = new ApiError('Save unavailable', 503)
  await assert.rejects(
    first.withAccount(account, async () => {
      throw ordinary
    }),
    (error) => error === ordinary,
  )
  assert.equal(first.state()?.kind, 'active')
  expireAccess()
  expireRefresh()
  await assert.rejects(
    first.withAccount(account, async () => assert.fail('Unexpected write')),
    AccountSessionChangedError,
  )
  assert.equal(first.state()?.kind, 'expired')
  assert.equal(await first.restore(), null)
})

test('switching accounts invalidates stale organization writes and logout actions', async () => {
  const { first, second, writes } = fixture()
  const stale = await second.restore()
  assert(stale)
  await first.login({ email: bob.email, password: 'fixture password' })
  await assert.rejects(
    second.createOrganization(stale, intent),
    /session changed/,
  )
  await assert.rejects(second.logout(stale), /session changed/)
  let ran = false
  await assert.rejects(
    second.withAccount(stale, async () => {
      ran = true
    }),
    /session changed/,
  )
  assert.equal(ran, false)
  const active = await second.restore()
  assert(active)
  assert.equal(active.user.id, bob.id)
  assert.equal(writes(), 0)
  assert.equal((await second.createOrganization(active, intent)).role, 'owner')
  await first.logout(active)
  assert.equal(await second.restore(), null)
})

test('a pending logout survives reload, rejected login and interrupted login', async () => {
  const { first, second, failLogout, boundary, refreshes, logoutRequests } =
    fixture()
  const active = await first.restore()
  assert(active)
  failLogout(true)
  await assert.rejects(first.logout(active))
  const pending = first.state()
  assert.equal(pending?.kind, 'logout')
  assert.equal(pending.operation.revision, active.revision)
  assert.equal(pending.operation.sessionId, active.sessionId)
  assert.equal(await second.restore(), null)
  await assert.rejects(
    second.login({ email: bob.email, password: 'wrong' }),
    /Invalid email or password/,
  )
  assert.deepEqual(second.state(), pending)
  boundary.write(
    JSON.stringify({ kind: 'login', pendingLogout: pending.operation }),
  )
  assert.equal(await second.restore(), null)
  assert.deepEqual(second.state(), pending)
  assert.equal(refreshes(), 1)
  failLogout(false)
  await second.retryLogout(pending.operation)
  assert.deepEqual(logoutRequests, [active.sessionId, active.sessionId])
  assert.equal(first.state()?.kind, 'signed-out')
})

test('a stale cross-tab retry cannot act on a newer pending logout', async () => {
  const { first, second, failLogout, logoutRequests } = fixture()
  const active = await first.restore()
  assert(active)
  failLogout(true)
  await assert.rejects(first.logout(active))
  const stale = first.state()
  assert.equal(stale?.kind, 'logout')
  await second.login({ email: bob.email, password: 'fixture password' })
  const replacement = await second.restore()
  assert(replacement)
  assert.equal(replacement.user.id, bob.id)
  await assert.rejects(second.logout(replacement))
  const current = second.state()
  assert.equal(current?.kind, 'logout')
  assert.notEqual(current.operation.id, stale.operation.id)
  await assert.rejects(first.retryLogout(stale.operation), /request changed/)
  assert.deepEqual(logoutRequests, [active.sessionId, replacement.sessionId])
  assert.deepEqual(second.state(), current)
})

test('an uncertain login retains the old operation but its retry cannot revoke replacement cookies', async () => {
  const { first, second, failLogout, loseLoginResponse } = fixture()
  const active = await first.restore()
  assert(active)
  failLogout(true)
  await assert.rejects(first.logout(active))
  const pending = first.state()
  assert.equal(pending?.kind, 'logout')
  loseLoginResponse()
  await assert.rejects(
    second.login({ email: bob.email, password: 'fixture password' }),
    /unexpected response/,
  )
  assert.equal(await second.restore(), null)
  assert.deepEqual(second.state(), pending)
  await assert.rejects(
    second.retryLogout(pending.operation),
    /browser session changed/,
  )
  assert.equal(first.state()?.kind, 'reauthenticate')
  assert.equal(await first.restore(), null)
  assert.equal(first.state()?.kind, 'reauthenticate')
  await assert.rejects(first.retryLogout(pending.operation), /request changed/)
})

test('only authoritative creation replay errors release the pending intent', async () => {
  const responses = [
    [404, 'organization_creation_unavailable', true],
    [409, 'organization_creation_conflict', true],
    [404, undefined, false],
    [409, undefined, false],
    [429, undefined, false],
    [401, undefined, false],
    [403, undefined, false],
    [500, 'organization_creation_unavailable', false],
    [201, undefined, false],
  ] as const
  for (const [status, code, terminal] of responses) {
    const api = createApiClient('http://localhost:4001', async () =>
      Response.json({ error: 'Request failed', code }, { status }),
    )
    await assert.rejects(api.createOrganization(intent), (error: unknown) => {
      assert.equal(isTerminalOrganizationCreationError(error), terminal)
      return true
    })
  }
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

test('shared transport rejects unexpected DELETE responses and preserves request policy', async () => {
  const id = randomUUID()
  const api = createApiClient('https://api.example.test', async (url, init) => {
    assert.equal(
      url,
      'https://api.example.test/organizations/' + id + '/contracts/' + id,
    )
    assert.equal(init?.method, 'DELETE')
    assert.equal(init?.cache, 'no-store')
    assert.equal(init?.credentials, 'include')
    assert.equal(init?.redirect, 'error')
    assert.ok(init?.signal instanceof AbortSignal)
    assert.equal(new Headers(init?.headers).get('X-Pactly-CSRF'), '1')
    assert.equal(init?.body, JSON.stringify({ version: 3 }))
    return Response.json({})
  })
  await assert.rejects(api.deleteContract(id, id, 3), /unexpected response/)
})

test('administration queries cannot read a replacement account or a signed-out or expired session', async (t) => {
  for (const transition of ['logout', 'expired', 'login'] as const) {
    const { api, first, second, expireAccess, expireRefresh } = fixture()
    const account = await first.restore()
    assert(account)
    const scope = {
      userId: account.user.id,
      revision: account.revision,
      organizationId: randomUUID(),
    }
    const request: AccountRequest = (run) => first.withAccount(account, run)
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    t.after(() => client.clear())
    const members = t.mock.method(api, 'members', async () => ({ members: [] }))
    const invitations = t.mock.method(api, 'invitations', async () => ({
      invitations: [],
    }))
    if (transition === 'logout') await second.logout(account)
    if (transition === 'login')
      await second.login({ email: bob.email, password: 'fixture password' })
    if (transition === 'expired') {
      expireAccess()
      expireRefresh()
    }
    await assert.rejects(
      client.fetchQuery(rosterOptions(scope, request)),
      AccountSessionChangedError,
    )
    await assert.rejects(
      client.fetchQuery(invitationOptions(scope, request, true)),
      AccountSessionChangedError,
    )
    assert.equal(members.mock.callCount(), 0)
    assert.equal(invitations.mock.callCount(), 0)
  }
})

test('queued membership reconciliation skips a replacement account', async (t) => {
  const { first, second, api } = fixture()
  const account = await first.restore()
  assert(account)
  const organizations = t.mock.method(api, 'organizations')
  const replacing = second.login({
    email: bob.email,
    password: 'fixture password',
  })
  const restoring = first.restore(account)
  await replacing
  assert.equal(await restoring, undefined)
  assert.equal(organizations.mock.callCount(), 0)
})

test('an overlapping access retry applies expiration without signing out a replacement', async (t) => {
  // Drive the real hook's view updates without a DOM. Call load directly for
  // the initial mount, focus event, and Retry access check.
  const react =
    'data:text/javascript,' +
    encodeURIComponent(
      [
        'export let view',
        'export function useState(initial) {',
        '  view = initial',
        '  return [view, update => { view = typeof update === "function" ? update(view) : update }]',
        '}',
        'export const useRef = current => ({ current })',
        'export const useCallback = callback => callback',
        'export const useEffect = () => {}',
      ].join('\n'),
    )
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (
        specifier === 'react' &&
        context.parentURL?.endsWith('/use-account-session.ts')
      )
        return next(react, context)
      return next(specifier, context)
    },
  })
  const { useAccountSession } =
    await import('../features/workspace/use-account-session').finally(() =>
      hooks.deregister(),
    )
  const state: { readonly view: ReturnType<typeof useAccountSession>['view'] } =
    await import(react)

  for (const replace of [false, true]) {
    const { first, second, api, expireRefresh, refreshes } = fixture()
    const { load } = useAccountSession({ key: 'test-session', ...first })
    await load()
    assert.equal(state.view.state, 'ready')
    const { account } = state.view
    const organizationId = randomUUID()

    const failed = t.mock.method(api, 'organizations', async () => {
      throw new ApiError('Unavailable', 503)
    })
    await load(false, account, organizationId)
    assert.deepEqual(state.view, {
      state: 'ready',
      account,
      revalidatingOrganizations: [organizationId],
    })
    failed.mock.restore()

    const started = Promise.withResolvers<void>()
    const access = Promise.withResolvers<never>()
    const me = t.mock.method(api, 'me', () => {
      started.resolve()
      return access.promise
    })
    expireRefresh()
    const focus = load()
    await started.promise
    const replacing = replace
      ? second.login({ email: bob.email, password: 'fixture password' })
      : undefined
    const retry = load(false, account, organizationId)
    const refreshCount = refreshes()
    access.reject(new ApiError('Expired session', 401))
    await Promise.all([focus, retry, replacing])
    assert.equal(refreshes(), refreshCount + 1)

    if (replace) {
      assert.deepEqual(state.view, {
        state: 'ready',
        account,
        revalidatingOrganizations: [organizationId],
      })
      me.mock.restore()
      await load()
      assert.equal(state.view.state, 'ready')
      assert.deepEqual(state.view.account.user, bob)
      assert.notEqual(state.view.account.revision, account.revision)
    } else {
      assert.deepEqual(state.view, {
        state: 'signed-out',
        marker: { kind: 'expired' },
      })
    }
  }
})
