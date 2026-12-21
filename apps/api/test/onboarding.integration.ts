import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  organizationListResponseSchema,
  organizationResponseSchema,
  registerResponseSchema,
} from '@pactly/contracts'
import { createDatabase, Prisma } from '@pactly/database'
import { createApp } from '../src/app.js'
import { digestToken } from '../src/auth/credentials.js'
import { createRegistrationMailer } from '../src/auth/registration-mail.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import {
  createOrganizationRouter,
  requireOrganization,
  requireOrganizationRole,
} from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'
import { mailbox, mailSmtp, readMailCode } from './mailpit.js'

const origin = 'https://app.example.com'
const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)
const readCode = (email: string, previous?: string) =>
  readMailCode(email, 'Registration', previous)

test('onboarding and organization access with PostgreSQL', async (t) => {
  const db = createDatabase(url)
  const prefix = `onboarding-${randomUUID()}`
  const input = (suffix: string) => ({
    email: `${prefix}-${suffix}@example.com`,
    name: 'Test member',
    password: 'an integration fixture password',
    organization: { name: `${prefix}-${suffix}` },
  })
  const sessions = createSessionService(db, randomBytes(32))
  const organizations = createOrganizationService(db)
  const registration = createRegistrationService(
    db,
    createRegistrationMailer(mailSmtp),
  )
  const auth = createAuthRoutes(
    sessions,
    { origin, secure: true },
    registration,
  )
  const router = createOrganizationRouter(organizations, sessions)
  // Exercise the role middleware without exposing test-only operations in production.
  router.get(
    '/:organizationId/owner',
    requireOrganization(organizations),
    requireOrganizationRole('owner'),
    (_req, res) => res.sendStatus(204),
  )
  router.get(
    '/:organizationId/edit',
    requireOrganization(organizations),
    requireOrganizationRole('owner', 'editor'),
    (_req, res) => res.sendStatus(204),
  )
  const server = createApp(async () => true, auth, router).listen(
    0,
    '127.0.0.1',
  )
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      await db.$transaction([
        db.registrationVerification.deleteMany({
          where: { email: { startsWith: prefix } },
        }),
        db.membership.deleteMany({
          where: { organization: { name: { startsWith: prefix } } },
        }),
        db.organizationCreation.deleteMany({
          where: { user: { email: { startsWith: prefix } } },
        }),
        db.organization.deleteMany({ where: { name: { startsWith: prefix } } }),
        db.user.deleteMany({ where: { email: { startsWith: prefix } } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}`

  function post(path: string, body: object, cookie?: string) {
    return fetch(base + path, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Pactly-CSRF': '1',
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(body),
    })
  }
  function get(path: string, cookie: string) {
    return fetch(base + path, { headers: { Origin: origin, Cookie: cookie } })
  }

  const primary = input('primary')
  const requestPath = '/auth/register/request'
  const denied = await fetch(base + requestPath, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(primary),
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), origin)
  const untrusted = await fetch(base + requestPath, {
    method: 'OPTIONS',
    headers: { Origin: 'https://untrusted.example.com' },
  })
  assert.equal(untrusted.status, 403)
  assert.equal(untrusted.headers.get('Access-Control-Allow-Origin'), null)
  assert.equal((await post(requestPath, primary)).status, 400)
  const request = await post(requestPath, {
    email: ` ${primary.email.toUpperCase()} `,
  })
  assert.equal(request.status, 202)
  assert.deepEqual(await request.json(), { accepted: true })
  const token = await readCode(primary.email)
  const pending = await db.registrationVerification.findUniqueOrThrow({
    where: { email: primary.email },
  })
  assert.equal(pending.digest, digestToken(token))
  assert.notEqual(pending.digest, token)
  assert(pending.expiresAt.getTime() > Date.now())
  assert.equal(await db.user.count({ where: { email: primary.email } }), 0)
  assert.equal(
    await db.organization.count({ where: { name: primary.organization.name } }),
    0,
  )
  assert.equal(
    (
      await post('/auth/login', {
        email: primary.email,
        password: primary.password,
      })
    ).status,
    401,
  )
  assert.equal((await post('/auth/register', primary)).status, 400)
  assert.equal(
    (await post('/auth/register', { ...input('wrong-mailbox'), token })).status,
    400,
  )

  const signup = await post('/auth/register', {
    ...primary,
    email: ` ${primary.email.toUpperCase()} `,
    token,
  })
  assert.equal(signup.status, 201)
  const registered = registerResponseSchema.parse(await signup.json())
  assert.equal(registered.user.email, primary.email)
  assert.equal(registered.organization.role, 'owner')
  assert.equal(signup.headers.getSetCookie().length, 0)
  assert.equal(
    (await post('/auth/register', { ...primary, token })).status,
    400,
  )
  const account = await db.user.findUniqueOrThrow({
    where: { email: primary.email },
  })
  assert.match(account.passwordHash, /^\$argon2id\$/)
  assert(account.emailVerifiedAt)
  assert.equal(
    await db.registrationVerification.count({
      where: { email: primary.email },
    }),
    0,
  )
  await assert.rejects(
    db.user.create({
      data: {
        email: primary.email.toUpperCase(),
        name: primary.name,
        passwordHash: account.passwordHash,
      },
    }),
    /users_email_normalized_check/,
  )

  const legacy = input('legacy')
  await db.user.create({
    data: {
      email: legacy.email,
      name: legacy.name,
      passwordHash: account.passwordHash,
    },
  })
  const existing = await post(requestPath, { email: legacy.email })
  assert.equal(existing.status, 202)
  assert.deepEqual(await existing.json(), { accepted: true })
  assert.equal(
    await db.registrationVerification.count({ where: { email: legacy.email } }),
    0,
  )
  assert.deepEqual(await mailbox(legacy.email), [])
  const unchanged = await db.user.findUniqueOrThrow({
    where: { email: legacy.email },
  })
  assert.equal(unchanged.emailVerifiedAt, null)
  assert.equal(unchanged.passwordHash, account.passwordHash)
  const legacyLogin = await post('/auth/login', {
    email: legacy.email,
    password: primary.password,
  })
  assert.equal(legacyLogin.status, 200)

  // An account provisioned while a code was outstanding must stay untouched.
  await db.registrationVerification.create({
    data: {
      email: legacy.email,
      digest: digestToken(token),
      expiresAt: new Date(Date.now() + 60_000),
    },
  })
  assert.equal((await post('/auth/register', { ...legacy, token })).status, 400)
  assert.deepEqual(
    await db.user.findUniqueOrThrow({ where: { email: legacy.email } }),
    unchanged,
  )
  assert.equal(
    await db.organization.count({ where: { name: legacy.organization.name } }),
    0,
  )

  const concurrent = input('concurrent')
  const requests = await Promise.all([
    post(requestPath, { email: concurrent.email }),
    post(requestPath, { email: concurrent.email.toUpperCase() }),
  ])
  assert.deepEqual(
    requests.map(({ status }) => status),
    [202, 202],
  )
  const concurrentToken = await readCode(concurrent.email)
  assert.equal((await mailbox(concurrent.email)).length, 1)
  const results = await Promise.all([
    post('/auth/register', { ...concurrent, token: concurrentToken }),
    post('/auth/register', {
      ...concurrent,
      email: concurrent.email.toUpperCase(),
      token: concurrentToken,
    }),
  ])
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 400])
  assert.equal(await db.user.count({ where: { email: concurrent.email } }), 1)
  assert.equal(
    await db.organization.count({
      where: { name: concurrent.organization.name },
    }),
    1,
  )
  assert.equal(
    await db.membership.count({
      where: {
        user: { email: concurrent.email },
        organization: { name: concurrent.organization.name },
        role: 'owner',
      },
    }),
    1,
  )

  const rollback = input('rollback')
  await registration.requestEmail(rollback.email)
  const expiredToken = await readCode(rollback.email)
  await db.registrationVerification.update({
    where: { email: rollback.email },
    data: { expiresAt: new Date(0) },
  })
  assert.equal(
    (await post('/auth/register', { ...rollback, token: expiredToken })).status,
    400,
  )
  await registration.requestEmail(rollback.email)
  const retryToken = await readCode(rollback.email, expiredToken)
  // Bypass route validation to force the organization write to fail after user creation.
  await assert.rejects(
    registration.complete({
      ...rollback,
      token: retryToken,
      organization: { name: rollback.organization.name.padEnd(201, 'x') },
    }),
    (error: unknown) =>
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2000',
  )
  assert.equal(await db.user.count({ where: { email: rollback.email } }), 0)
  assert.equal(
    (
      await db.registrationVerification.findUniqueOrThrow({
        where: { email: rollback.email },
      })
    ).digest,
    digestToken(retryToken),
  )
  assert.equal(
    await db.organization.count({
      where: { name: { startsWith: rollback.organization.name } },
    }),
    0,
  )
  assert.equal(
    (await post('/auth/register', { ...rollback, token: retryToken })).status,
    201,
  )
  assert.equal(
    (await post(requestPath, { email: input('limited').email })).status,
    429,
  )
  assert.equal(
    (await post('/auth/register', { ...primary, token })).status,
    400,
  )
  assert.equal(
    (await post('/auth/register', { ...primary, token })).status,
    429,
  )

  const failedEmail = input('failed-delivery').email
  const failingRegistration = createRegistrationService(db, async () => {
    throw new Error('Fixture SMTP failure')
  })
  await failingRegistration.requestEmail(failedEmail)
  for (let i = 0; i < 100; i++) {
    if (
      !(await db.registrationVerification.count({
        where: { email: failedEmail },
      }))
    )
      break
    await delay(25)
  }
  assert.equal(
    await db.registrationVerification.count({ where: { email: failedEmail } }),
    0,
  )
  await registration.requestEmail(failedEmail)
  await readCode(failedEmail)
  assert.equal(await db.user.count({ where: { email: failedEmail } }), 0)

  assert.equal((await get('/organizations', '')).status, 401)
  assert.equal(
    (await post('/organizations', { name: `${prefix}-unauthorized` })).status,
    401,
  )
  const login = await post('/auth/login', {
    email: primary.email.toUpperCase(),
    password: primary.password,
  })
  assert.equal(login.status, 200)
  const header = login.headers
    .getSetCookie()
    .find((item) => item.startsWith(accessCookie + '='))
  assert(header)
  const cookie = header.split(';')[0]
  const noCsrf = await fetch(base + '/organizations', {
    method: 'POST',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: `${prefix}-csrf` }),
  })
  assert.equal(noCsrf.status, 403)
  assert.equal(noCsrf.headers.get('Access-Control-Allow-Credentials'), 'true')
  const created = await post(
    '/organizations',
    { name: `${prefix}-second`, requestId: randomUUID() },
    cookie,
  )
  assert.equal(created.status, 201)
  const second = organizationResponseSchema.parse(
    await created.json(),
  ).organization
  assert.equal(second.role, 'owner')

  const outsider = await db.user.findUniqueOrThrow({
    where: { email: concurrent.email },
  })
  const outsiderOrg = await db.membership.findFirstOrThrow({
    where: { userId: outsider.id },
  })
  assert.equal(
    (await get(`/organizations/${outsiderOrg.tenantId}`, cookie)).status,
    404,
  )
  assert.equal(
    (await get(`/organizations/${randomUUID()}`, cookie)).status,
    404,
  )
  assert.equal((await get('/organizations/not-a-uuid', cookie)).status, 400)

  const viewer = await db.organization.create({
    data: {
      name: `${prefix}-viewer`,
      memberships: { create: { userId: account.id, role: 'viewer' } },
    },
  })
  await db.membership.create({
    data: {
      tenantId: outsiderOrg.tenantId,
      userId: account.id,
      role: 'editor',
    },
  })
  const list = await get('/organizations', cookie)
  assert.equal(list.status, 200)
  const { organizations: visible } = organizationListResponseSchema.parse(
    await list.json(),
  )
  assert.deepEqual(
    new Map(visible.map(({ id, role }) => [id, role])),
    new Map([
      [registered.organization.id, 'owner'],
      [second.id, 'owner'],
      [viewer.id, 'viewer'],
      [outsiderOrg.tenantId, 'editor'],
    ]),
  )
  for (const [id, owner, edit] of [
    [second.id, 204, 204],
    [outsiderOrg.tenantId, 403, 204],
    [viewer.id, 403, 403],
  ] as const) {
    assert.equal((await get(`/organizations/${id}`, cookie)).status, 200)
    assert.equal(
      (await get(`/organizations/${id}/owner`, cookie)).status,
      owner,
    )
    assert.equal((await get(`/organizations/${id}/edit`, cookie)).status, edit)
  }

  const editorMembership = {
    tenantId: outsiderOrg.tenantId,
    userId: account.id,
  }
  await db.membership.update({
    where: { tenantId_userId: editorMembership },
    data: { role: 'viewer' },
  })
  assert.equal(
    (await get(`/organizations/${outsiderOrg.tenantId}/edit`, cookie)).status,
    403,
  )
  await db.membership.delete({ where: { tenantId_userId: editorMembership } })
  assert.equal(
    (await get(`/organizations/${outsiderOrg.tenantId}`, cookie)).status,
    404,
  )
  await db.organization.update({
    where: { id: viewer.id },
    data: { deletedAt: new Date() },
  })
  assert.equal((await get(`/organizations/${viewer.id}`, cookie)).status, 404)
  const remaining = organizationListResponseSchema.parse(
    await (await get('/organizations', cookie)).json(),
  )
  assert.deepEqual(
    new Set(remaining.organizations.map(({ id }) => id)),
    new Set([registered.organization.id, second.id]),
  )

  await t.test(
    'concurrent organization requests share one tenant and preserve current membership scope',
    async () => {
      const intent = {
        name: `${prefix}-concurrent-create`,
        requestId: randomUUID(),
      }
      assert.equal(
        (await post('/organizations', { name: intent.name }, cookie)).status,
        400,
      )
      const concurrent = await Promise.all(
        Array.from({ length: 4 }, () => post('/organizations', intent, cookie)),
      )
      assert.deepEqual(
        concurrent.map(({ status }) => status).sort(),
        [200, 200, 200, 201],
      )
      const results = await Promise.all(
        concurrent.map(
          async (response) =>
            organizationResponseSchema.parse(await response.json())
              .organization,
        ),
      )
      const [organization] = results
      assert.deepEqual(results, Array(4).fill(organization))
      assert.equal(
        await db.organization.count({ where: { name: intent.name } }),
        1,
      )
      assert.equal(
        await db.membership.count({ where: { tenantId: organization.id } }),
        1,
      )
      assert.equal(
        (
          await post(
            '/organizations',
            { ...intent, description: 'Different' },
            cookie,
          )
        ).status,
        409,
      )

      const otherSession = await sessions.login(
        outsider.email,
        primary.password,
        undefined,
        undefined,
      )
      assert(otherSession)
      const otherCookie = `${accessCookie}=${otherSession.accessToken}`
      const other = await post('/organizations', intent, otherCookie)
      assert.equal(other.status, 201)
      assert.notEqual(
        organizationResponseSchema.parse(await other.json()).organization.id,
        organization.id,
      )
      assert.equal(
        (await get(`/organizations/${organization.id}`, otherCookie)).status,
        404,
      )

      const membership = { tenantId: organization.id, userId: account.id }
      await db.membership.update({
        where: { tenantId_userId: membership },
        data: { role: 'viewer' },
      })
      const demoted = await post('/organizations', intent, cookie)
      assert.equal(demoted.status, 200)
      assert.equal(
        organizationResponseSchema.parse(await demoted.json()).organization
          .role,
        'viewer',
      )
      await db.membership.delete({ where: { tenantId_userId: membership } })
      const unavailable = await post('/organizations', intent, cookie)
      assert.equal(unavailable.status, 404)
      assert.equal(
        (await unavailable.json()).code,
        'organization_creation_unavailable',
      )
      assert.equal(
        await db.organization.count({ where: { name: intent.name } }),
        2,
      )
    },
  )

  await t.test(
    'retrying a committed creation after discarding its response returns the original organization',
    async () => {
      const intent = {
        name: `${prefix}-response-lost`,
        requestId: randomUUID(),
      }
      const original = await post('/organizations', intent, cookie)
      assert.equal(original.status, 201)
      await original.body?.cancel()
      const record = await db.organizationCreation.findUniqueOrThrow({
        where: {
          userId_requestId: { userId: account.id, requestId: intent.requestId },
        },
      })
      const replay = await post('/organizations', intent, cookie)
      assert.equal(replay.status, 200)
      assert.equal(
        organizationResponseSchema.parse(await replay.json()).organization.id,
        record.organizationId,
      )
      assert.equal(
        await db.organization.count({ where: { name: intent.name } }),
        1,
      )
    },
  )
})
