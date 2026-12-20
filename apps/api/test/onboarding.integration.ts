import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import {
  organizationListResponseSchema,
  organizationResponseSchema,
  registerResponseSchema,
} from '@pactly/contracts'
import { createDatabase, Prisma } from '@pactly/database'
import { createApp } from '../src/app.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import {
  createOrganizationRouter,
  requireOrganization,
  requireOrganizationRole,
} from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'

const origin = 'https://app.example.com'
const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)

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
  const auth = createAuthRoutes(
    sessions,
    { origin, secure: true },
    organizations.register,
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
        db.membership.deleteMany({
          where: { organization: { name: { startsWith: prefix } } },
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
  const denied = await fetch(base + '/auth/register', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(primary),
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), origin)
  const untrusted = await fetch(base + '/auth/register', {
    method: 'OPTIONS',
    headers: { Origin: 'https://untrusted.example.com' },
  })
  assert.equal(untrusted.status, 403)
  assert.equal(untrusted.headers.get('Access-Control-Allow-Origin'), null)
  assert.equal(await db.user.count({ where: { email: primary.email } }), 0)

  const signup = await post('/auth/register', {
    ...primary,
    email: ` ${primary.email.toUpperCase()} `,
  })
  assert.equal(signup.status, 201)
  const registered = registerResponseSchema.parse(await signup.json())
  assert.equal(registered.user.email, primary.email)
  assert.equal(registered.organization.role, 'owner')
  assert.equal(signup.headers.getSetCookie().length, 0)
  assert.equal((await post('/auth/register', primary)).status, 409)
  const account = await db.user.findUniqueOrThrow({
    where: { email: primary.email },
  })
  assert.match(account.passwordHash, /^\$argon2id\$/)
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

  const concurrent = input('concurrent')
  const results = await Promise.all([
    post('/auth/register', concurrent),
    post('/auth/register', {
      ...concurrent,
      email: concurrent.email.toUpperCase(),
    }),
  ])
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409])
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
  // Bypass route validation to force the organization write to fail after user creation.
  await assert.rejects(
    organizations.register({
      ...rollback,
      organization: { name: rollback.organization.name.padEnd(201, 'x') },
    }),
    (error: unknown) =>
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2000',
  )
  assert.equal(await db.user.count({ where: { email: rollback.email } }), 0)
  assert.equal(
    await db.organization.count({
      where: { name: { startsWith: rollback.organization.name } },
    }),
    0,
  )
  assert.equal(
    (await post('/auth/register', { ...rollback, organization: { name: '' } }))
      .status,
    400,
  )
  assert.equal((await post('/auth/register', rollback)).status, 429)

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
    { name: `${prefix}-second` },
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
})
