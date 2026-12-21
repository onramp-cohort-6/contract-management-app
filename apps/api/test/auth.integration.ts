import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { sessionResponseSchema } from '@pactly/contracts'
import { createDatabase } from '@pactly/database'
import { createApp } from '../src/app.js'
import {
  accessTokens,
  hashPassword,
  refreshDigest,
} from '../src/auth/credentials.js'
import {
  accessCookie,
  createAuthRoutes,
  refreshCookie,
} from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import { createRegistrationService } from '../src/auth/registration-service.js'

const origin = 'https://app.example.com'
const password = 'integration fixture password'
const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)

test('authentication HTTP lifecycle with PostgreSQL', async (t) => {
  const db = createDatabase(url)
  const email = `auth-${randomUUID()}@example.com`
  t.after(async () => {
    try {
      await db.user.deleteMany({ where: { email } })
    } finally {
      await db.$disconnect()
    }
  })
  const account = await db.user.create({
    data: {
      email,
      name: 'Auth fixture',
      passwordHash: await hashPassword(password),
    },
  })
  const key = randomBytes(32)
  const sessions = createSessionService(db, key)
  const auth = createAuthRoutes(
    sessions,
    { origin, secure: true },
    createRegistrationService(db, async () => {}),
  )
  const server = createApp(async () => true, auth).listen(0, '127.0.0.1')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}/auth`

  let loginAttempts = 0
  function post(path: string, cookie = '', body?: object) {
    if (path === '/login') loginAttempts++
    return fetch(base + path, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Pactly-CSRF': '1',
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  }
  function assertTrustedCors(res: Response) {
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin)
    assert.equal(res.headers.get('Access-Control-Allow-Credentials'), 'true')
    assert.equal(res.headers.get('Vary'), 'Origin')
  }
  function cookieHeader(response: Response, name: string) {
    const header = response.headers
      .getSetCookie()
      .find((value) => value.startsWith(name + '='))
    assert(header)
    return header
  }
  function cookie(response: Response, name: string) {
    return cookieHeader(response, name).split(';')[0]
  }
  function assertRefreshDeadline(response: Response, deadline: Date) {
    const expiry = /; Expires=([^;]+)/i.exec(
      cookieHeader(response, refreshCookie),
    )
    assert(expiry)
    // HTTP cookie expiry has second precision, unlike the database deadline.
    assert(Math.abs(Date.parse(expiry[1]) - deadline.getTime()) < 1000)
  }
  function me(token: string) {
    return fetch(base + '/me', { headers: { Cookie: token } })
  }
  async function login() {
    const res = await post('/login', '', {
      email: ` ${email.toUpperCase()} `,
      password,
    })
    assert.equal(res.status, 200)
    const { user } = sessionResponseSchema.parse(await res.json())
    assert.deepEqual(user, { id: account.id, email, name: account.name })
    return res
  }

  await t.test('invalid and unknown credentials share a response', async () => {
    for (const attempt of [
      { email, password: 'wrong' },
      { email: 'missing@example.com', password },
    ]) {
      const res = await post('/login', '', attempt)
      assert.equal(res.status, 401)
      assert.deepEqual(await res.json(), { error: 'Invalid email or password' })
    }
    assert.equal((await post('/login', '', { email })).status, 400)
    assert.equal((await me('')).status, 401)
  })

  await t.test(
    'auth CORS is exact and POST requires the CSRF header',
    async () => {
      const headers = {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, X-Pactly-CSRF',
      }
      const preflight = await fetch(base + '/login', {
        method: 'OPTIONS',
        headers,
      })
      assert.equal(preflight.status, 204)
      assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin)
      assert.equal(
        preflight.headers.get('Access-Control-Allow-Credentials'),
        'true',
      )
      for (const rejected of [
        { ...headers, Origin: 'https://other.example.com' },
        { ...headers, 'Access-Control-Request-Method': 'TRACE' },
        { ...headers, 'Access-Control-Request-Headers': 'X-Unknown' },
      ]) {
        const response = await fetch(base + '/login', {
          method: 'OPTIONS',
          headers: rejected,
        })
        assert.equal(response.status, 403)
        assert.equal(response.headers.get('Access-Control-Allow-Methods'), null)
      }
      const denied = await fetch(base + '/logout', {
        method: 'POST',
        headers: { Origin: 'https://other.example.com', 'X-Pactly-CSRF': '1' },
      })
      assert.equal(denied.status, 403)
      assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null)
      assert.equal(
        (
          await fetch(base + '/logout', {
            method: 'POST',
            headers: { Origin: origin },
          })
        ).status,
        403,
      )
    },
  )

  await t.test('trusted origins can read JSON parser errors', async () => {
    for (const [body, status] of [
      ['{', 400],
      [JSON.stringify({ password: 'a'.repeat(103_000) }), 413],
    ] as const) {
      const response = await fetch(base + '/login', {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-Pactly-CSRF': '1',
          'Content-Type': 'application/json',
        },
        body,
      })
      assert.equal(response.status, status)
      assertTrustedCors(response)
      assert.deepEqual(await response.json(), { error: 'Invalid request' })
    }
  })

  await t.test(
    'rotation preserves the seven-day deadline and replay revokes the session',
    async () => {
      const beforeLogin = Date.now()
      const loggedIn = await login()
      const afterLogin = Date.now()
      for (const header of loggedIn.headers.getSetCookie()) {
        assert.match(header, /HttpOnly/i)
        assert.match(header, /Secure/i)
        assert.match(header, /SameSite=Lax/i)
      }
      const oldRefresh = cookie(loggedIn, refreshCookie)
      const digest = refreshDigest(oldRefresh.slice(refreshCookie.length + 1))
      assert(digest)
      const stored = await db.refreshToken.findUniqueOrThrow({
        where: { digest },
        include: { session: true },
      })
      const deadline = stored.session.expiresAt
      const sevenDays = 7 * 24 * 60 * 60 * 1000
      assert(deadline.getTime() >= beforeLogin + sevenDays)
      assert(deadline.getTime() <= afterLogin + sevenDays)
      assertRefreshDeadline(loggedIn, deadline)
      assert.equal(stored.consumedAt, null)
      assert.equal((await me(cookie(loggedIn, accessCookie))).status, 200)
      const rotated = await post('/refresh', oldRefresh)
      assert.equal(rotated.status, 200)
      assertRefreshDeadline(rotated, deadline)
      const newRefresh = cookie(rotated, refreshCookie)
      assert.notEqual(oldRefresh, newRefresh)
      const consumed = await db.refreshToken.findUniqueOrThrow({
        where: { digest },
        include: { session: true },
      })
      assert(consumed.consumedAt)
      assert.deepEqual(consumed.session.expiresAt, deadline)
      assert.equal((await post('/refresh', oldRefresh)).status, 401)
      assert.equal((await me(cookie(rotated, accessCookie))).status, 401)
      assert.equal((await post('/refresh', newRefresh)).status, 401)
    },
  )

  await t.test('expired access JWTs cannot use an active session', async () => {
    const loggedIn = await login()
    const session = await db.session.findFirstOrThrow({
      where: {
        userId: account.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    })
    const expired = await accessTokens(key).issue(
      account.id,
      session.id,
      new Date(0),
    )
    assert.equal((await me(`${accessCookie}=${expired}`)).status, 401)
    assert.equal(
      (await post('/refresh', cookie(loggedIn, refreshCookie))).status,
      200,
    )
  })

  await t.test(
    'concurrent refresh consumes the token at most once',
    async () => {
      const token = cookie(await login(), refreshCookie)
      const results = await Promise.all([
        post('/refresh', token),
        post('/refresh', token),
      ])
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 401])
      const winner = results.find(({ status }) => status === 200)
      assert(winner)
      assert.equal((await me(cookie(winner, accessCookie))).status, 401)
    },
  )

  await t.test('expired sessions reject valid cookies', async () => {
    const loggedIn = await login()
    await db.session.updateMany({
      where: { userId: account.id, revokedAt: null },
      data: { expiresAt: new Date(0) },
    })
    assert.equal((await me(cookie(loggedIn, accessCookie))).status, 401)
    assert.equal(
      (await post('/refresh', cookie(loggedIn, refreshCookie))).status,
      401,
    )
  })

  await t.test(
    'logout revokes access and refresh even without an access cookie',
    async () => {
      const loggedIn = await login()
      const refresh = cookie(loggedIn, refreshCookie)
      const out = await post('/logout', refresh)
      assert.equal(out.status, 200)
      assert.equal(cookie(out, accessCookie), accessCookie + '=')
      assert.equal(cookie(out, refreshCookie), refreshCookie + '=')
      assert.equal((await me(cookie(loggedIn, accessCookie))).status, 401)
      assert.equal((await post('/refresh', refresh)).status, 401)
      assert.equal((await post('/logout')).status, 200)
    },
  )

  await t.test(
    'switching accounts retires the presented session, including a rotated token',
    async () => {
      const nextAccount = await db.user.create({
        data: {
          email: email.replace('auth-', 'next-'),
          name: 'Second account',
          passwordHash: account.passwordHash,
        },
      })
      try {
        const first = await sessions.login(
          email,
          password,
          undefined,
          undefined,
        )
        assert(first)
        const inFlight = await sessions.refresh(first.refreshToken)
        assert(inFlight)
        const second = await post(
          '/login',
          `${refreshCookie}=${first.refreshToken}`,
          {
            email: nextAccount.email.toUpperCase(),
            password,
          },
        )
        assert.equal(second.status, 200)
        const { user, sessionId } = sessionResponseSchema.parse(
          await second.json(),
        )
        assert.deepEqual(user, {
          id: nextAccount.id,
          email: nextAccount.email,
          name: nextAccount.name,
        })
        assert.equal(
          (await me(`${accessCookie}=${inFlight.accessToken}`)).status,
          401,
        )
        assert.equal(
          (await post('/refresh', `${refreshCookie}=${inFlight.refreshToken}`))
            .status,
          401,
        )
        const current = await me(cookie(second, accessCookie))
        assert.equal(current.status, 200)
        assert.equal(
          sessionResponseSchema.parse(await current.json()).sessionId,
          sessionId,
        )
      } finally {
        await db.user.delete({ where: { id: nextAccount.id } })
      }
    },
  )

  await t.test(
    'a bound logout cannot clear or revoke replacement cookies for the same account',
    async () => {
      const previous = await sessions.login(
        email,
        password,
        undefined,
        undefined,
      )
      assert(previous)
      const replacement = await sessions.login(
        email,
        password,
        previous.refreshToken,
        previous.accessToken,
      )
      assert(replacement)
      const refresh = `${refreshCookie}=${replacement.refreshToken}`
      const stale = await post('/logout', refresh, {
        sessionId: previous.sessionId,
      })
      assert.equal(stale.status, 409)
      assert.equal((await stale.json()).code, 'logout_session_mismatch')
      assert.deepEqual(stale.headers.getSetCookie(), [])
      assert.equal(
        (await me(`${accessCookie}=${replacement.accessToken}`)).status,
        200,
      )

      const out = await post('/logout', refresh, {
        sessionId: replacement.sessionId,
      })
      assert.equal(out.status, 200)
      assert.equal(
        (await me(`${accessCookie}=${replacement.accessToken}`)).status,
        401,
      )
      assert.equal(
        (await post('/logout', '', { sessionId: replacement.sessionId }))
          .status,
        200,
      )
    },
  )

  await t.test('login has a separate rate limit', async () => {
    while (loginAttempts < 10) {
      assert.equal(
        (await post('/login', '', { email, password: 'wrong' })).status,
        401,
      )
    }
    assert.equal((await post('/login', '', { email, password })).status, 429)
  })

  await t.test(
    'trusted origins can read the global rate-limit response',
    async () => {
      for (let i = 0; i <= 120; i++) {
        const response = await fetch(base + '/me', {
          headers: { Origin: origin },
        })
        const body: unknown = await response.json()
        assertTrustedCors(response)
        if (response.status === 429) {
          assert.deepEqual(body, { error: 'Too many requests' })
          const preflight = await fetch(base + '/logout', {
            method: 'OPTIONS',
            headers: {
              Origin: origin,
              'Access-Control-Request-Method': 'POST',
              'Access-Control-Request-Headers': 'x-pactly-csrf',
            },
          })
          assert.equal(preflight.status, 204)
          const actual = await post('/logout')
          assert.equal(actual.status, 429)
          assertTrustedCors(actual)
          assert.match(
            actual.headers.get('Access-Control-Expose-Headers') ?? '',
            /(?:^|,\s*)Retry-After(?:,|$)/,
          )
          assert.match(actual.headers.get('Retry-After') ?? '', /^\d+$/)
          assert.deepEqual(await actual.json(), { error: 'Too many requests' })
          return
        }
        assert.equal(response.status, 401)
      }
      assert.fail('Global rate limit did not reject a request')
    },
  )
})
