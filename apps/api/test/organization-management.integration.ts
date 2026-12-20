import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import {
  organizationMemberResponseSchema,
  organizationMembersResponseSchema,
  organizationResponseSchema,
  type MembershipRole,
} from '@pactly/contracts'
import { createDatabase, Prisma } from '@pactly/database'
import { createApp } from '../src/app.js'
import { hashPassword } from '../src/auth/credentials.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import { createOrganizationRouter } from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)
const origin = 'https://app.example.com'

test('organization management with PostgreSQL', async (t) => {
  const db = createDatabase(url)
  const prefix = `management-${randomUUID()}`
  const organizationIds: string[] = []
  const sessions = createSessionService(db, randomBytes(32))
  const organizations = createOrganizationService(db)
  const auth = createAuthRoutes(
    sessions,
    { origin, secure: true },
    createRegistrationService(db, async () => {}),
  )
  const server = createApp(
    async () => true,
    auth,
    createOrganizationRouter(organizations, sessions),
  ).listen(0, '127.0.0.1')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      const ids = { in: organizationIds }
      await db.$transaction([
        db.membership.deleteMany({ where: { tenantId: ids } }),
        db.organization.deleteMany({ where: { id: ids } }),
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
  const password = 'management integration password'
  const passwordHash = await hashPassword(password)

  async function user(name: string) {
    const email = `${prefix}-${name}@example.com`
    const account = await db.user.create({
      data: { email, name, passwordHash },
    })
    const session = await sessions.login(email, password, undefined, undefined)
    assert(session)
    return { id: account.id, cookie: `${accessCookie}=${session.accessToken}` }
  }
  const [first, second, editor, viewer] = await Promise.all(
    ['first', 'second', 'editor', 'viewer'].map(user),
  )
  const legacyProfile = await db.user.create({
    data: { email: `${prefix}-legacy`, name: 'Legacy member', passwordHash },
    select: { id: true, email: true, name: true },
  })

  async function workspace(
    name: string,
    ...members: { userId: string; role: MembershipRole }[]
  ) {
    const organization = await db.organization.create({
      data: {
        name: `${prefix}-${name}`,
        description: 'Original description',
        memberships: { create: members },
      },
      include: { memberships: true },
    })
    organizationIds.push(organization.id)
    return organization
  }
  function member(
    organization: Awaited<ReturnType<typeof workspace>>,
    userId: string,
  ) {
    const membership = organization.memberships.find(
      (item) => item.userId === userId,
    )
    assert(membership)
    return membership.id
  }
  function request(
    tenantId: string,
    path: string,
    actor: { cookie: string } | null,
    method = 'GET',
    body?: object,
    csrf = true,
  ) {
    return fetch(`${base}/organizations/${tenantId}${path}`, {
      method,
      headers: {
        Origin: origin,
        ...(actor && { Cookie: actor.cookie }),
        ...(csrf && { 'X-Pactly-CSRF': '1' }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  }

  await t.test(
    'member listing is scoped and only owners can change settings or memberships',
    async () => {
      const org = await workspace(
        'access',
        { userId: first.id, role: 'owner' },
        { userId: editor.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      )
      const other = await workspace(
        'unrelated',
        { userId: second.id, role: 'owner' },
        { userId: editor.id, role: 'owner' },
      )
      const target = `/members/${member(org, viewer.id)}`
      const unauthorized = await request(org.id, '/members', null)
      assert.equal(unauthorized.status, 401)
      assert.equal((await request(org.id, '/members', second)).status, 404)
      for (const actor of [first, editor, viewer]) {
        const response = await request(org.id, '/members', actor)
        assert.equal(response.status, 200)
        const body: unknown = await response.json()
        const { members } = organizationMembersResponseSchema.parse(body)
        assert.deepEqual(body, { members })
        assert.deepEqual(
          new Set(members.map(({ user }) => user.id)),
          new Set([first.id, editor.id, viewer.id]),
        )
      }
      for (const actor of [editor, viewer]) {
        assert.equal(
          (await request(org.id, target, actor, 'PATCH', { role: 'owner' }))
            .status,
          403,
        )
        assert.equal(
          (await request(org.id, target, actor, 'DELETE')).status,
          403,
        )
        assert.equal(
          (await request(org.id, '', actor, 'PATCH', { name: 'Forbidden' }))
            .status,
          403,
        )
      }
      assert.equal(
        (
          await request(other.id, '', editor, 'PATCH', {
            description: 'Allowed in the other workspace',
          })
        ).status,
        200,
      )
      assert.equal(
        (
          await request(
            org.id,
            `/members/${member(other, second.id)}`,
            first,
            'DELETE',
          )
        ).status,
        404,
      )
      assert.equal(
        (
          await request(org.id, `/members/${randomUUID()}`, first, 'PATCH', {
            role: 'viewer',
          })
        ).status,
        404,
      )
      assert.equal(
        (await request(org.id, '/members/not-a-uuid', first, 'DELETE')).status,
        400,
      )
      assert.equal(
        (
          await request(org.id, target, first, 'PATCH', {
            role: 'owner',
            userId: first.id,
          })
        ).status,
        400,
      )
      const preflight = await request(org.id, target, null, 'OPTIONS')
      assert.equal(preflight.status, 204)
      assert.match(
        preflight.headers.get('Access-Control-Allow-Methods') ?? '',
        /PATCH, DELETE/,
      )
      assert.equal(
        (await request(org.id, target, first, 'DELETE', undefined, false))
          .status,
        403,
      )
      await db.organization.update({
        where: { id: other.id },
        data: { deletedAt: new Date() },
      })
      assert.equal((await request(other.id, '/members', editor)).status, 404)
      assert.equal(
        (await request(other.id, '', editor, 'PATCH', { name: 'Forbidden' }))
          .status,
        404,
      )
    },
  )

  await t.test(
    'member listing returns the complete roster with retained legacy profiles',
    async () => {
      const org = await workspace(
        'legacy-roster',
        { userId: first.id, role: 'owner' },
        { userId: legacyProfile.id, role: 'viewer' },
      )
      const response = await request(org.id, '/members', first)
      assert.equal(response.status, 200)
      const body: unknown = await response.json()
      const { members } = organizationMembersResponseSchema.parse(body)
      assert.deepEqual(body, { members })
      assert.equal(members.length, 2)
      assert.deepEqual(
        members.find(({ id }) => id === member(org, legacyProfile.id))?.user,
        legacyProfile,
      )
    },
  )

  await t.test(
    'a legacy profile role change returns the role that was committed',
    async () => {
      const org = await workspace(
        'legacy-role',
        { userId: first.id, role: 'owner' },
        { userId: legacyProfile.id, role: 'viewer' },
      )
      const membershipId = member(org, legacyProfile.id)
      const response = await request(
        org.id,
        `/members/${membershipId}`,
        first,
        'PATCH',
        { role: 'editor' },
      )
      const saved = await db.membership.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: org.id, id: membershipId } },
      })
      assert.deepEqual([response.status, saved.role], [200, 'editor'])
      const body: unknown = await response.json()
      assert.deepEqual(body, {
        member: {
          id: membershipId,
          role: saved.role,
          joinedAt: saved.joinedAt.toISOString(),
          user: legacyProfile,
        },
      })
    },
  )

  await t.test(
    'role change rolls back if its promised response fails validation',
    async (context) => {
      const org = await workspace(
        'response-rollback',
        { userId: first.id, role: 'owner' },
        { userId: viewer.id, role: 'viewer' },
      )
      const membershipId = member(org, viewer.id)
      const where = { tenantId_id: { tenantId: org.id, id: membershipId } }
      const validation = context.mock.method(
        organizationMemberResponseSchema,
        'parse',
        () => {
          throw new Error('Fixture response validation failure')
        },
      )
      const response = await request(
        org.id,
        `/members/${membershipId}`,
        first,
        'PATCH',
        { role: 'editor' },
      )
      assert.equal(response.status, 500)
      assert.equal(validation.mock.callCount(), 1)
      assert.deepEqual(await response.json(), {
        error: 'Internal server error',
      })
      const saved = await db.membership.findUniqueOrThrow({ where })
      assert.equal(saved.role, 'viewer')
    },
  )

  await t.test(
    'role changes take effect immediately and self-removal only removes the membership',
    async () => {
      const org = await workspace(
        'self',
        { userId: first.id, role: 'owner' },
        { userId: second.id, role: 'viewer' },
      )
      const other = await workspace(
        'self-elsewhere',
        { userId: first.id, role: 'owner' },
        { userId: second.id, role: 'editor' },
      )
      const firstMember = `/members/${member(org, first.id)}`
      const secondMember = `/members/${member(org, second.id)}`
      assert.equal(
        (await request(org.id, firstMember, first, 'PATCH', { role: 'editor' }))
          .status,
        409,
      )
      assert.equal(
        (await request(org.id, firstMember, first, 'DELETE')).status,
        409,
      )
      const promotion = await request(org.id, secondMember, first, 'PATCH', {
        role: 'owner',
      })
      assert.equal(promotion.status, 200)
      assert.equal(
        organizationMemberResponseSchema.parse(await promotion.json()).member
          .role,
        'owner',
      )
      assert.equal(
        (await request(org.id, firstMember, first, 'PATCH', { role: 'editor' }))
          .status,
        200,
      )
      assert.equal(
        (await request(org.id, firstMember, first, 'DELETE')).status,
        403,
      )
      const deleted = await request(org.id, secondMember, second, 'DELETE')
      assert.equal(deleted.status, 409)
      assert.equal(
        (await request(org.id, firstMember, second, 'PATCH', { role: 'owner' }))
          .status,
        200,
      )
      assert.equal(
        (await request(org.id, secondMember, second, 'DELETE')).status,
        204,
      )
      assert.equal((await request(org.id, '/members', second)).status, 404)
      assert.equal(
        (await request(org.id, secondMember, first, 'DELETE')).status,
        404,
      )
      assert.equal(await db.user.count({ where: { id: second.id } }), 1)
      const otherMembership = await db.membership.findUniqueOrThrow({
        where: { tenantId_userId: { tenantId: other.id, userId: second.id } },
      })
      assert.equal(otherMembership.id, member(other, second.id))
      assert.equal(otherMembership.role, 'editor')
      assert.equal((await request(other.id, '/members', second)).status, 200)
      const identity = await fetch(`${base}/auth/me`, {
        headers: { Cookie: second.cookie },
      })
      assert.equal(identity.status, 200)
    },
  )

  await t.test(
    'simultaneous self-demotion and self-removal leave one owner',
    async () => {
      const org = await workspace(
        'self-race',
        { userId: first.id, role: 'owner' },
        { userId: second.id, role: 'owner' },
      )
      const results = await Promise.all([
        request(org.id, `/members/${member(org, first.id)}`, first, 'PATCH', {
          role: 'editor',
        }),
        request(org.id, `/members/${member(org, second.id)}`, second, 'DELETE'),
      ])
      assert.equal(results.filter(({ status }) => status === 409).length, 1)
      assert.equal(
        results.filter(({ status }) => status === 200 || status === 204).length,
        1,
      )
      assert.equal(
        await db.membership.count({
          where: { tenantId: org.id, role: 'owner' },
        }),
        1,
      )
    },
  )

  await t.test(
    'competing owners cannot act with authority revoked by the winning mutation',
    async () => {
      const org = await workspace(
        'authority-race',
        { userId: first.id, role: 'owner' },
        { userId: second.id, role: 'owner' },
      )
      const [demote, remove] = await Promise.all([
        request(org.id, `/members/${member(org, second.id)}`, first, 'PATCH', {
          role: 'viewer',
        }),
        request(org.id, `/members/${member(org, first.id)}`, second, 'DELETE'),
      ])
      assert(
        (demote.status === 200 && remove.status === 403) ||
          (demote.status === 404 && remove.status === 204),
      )
      assert.equal(
        await db.membership.count({
          where: { tenantId: org.id, role: 'owner' },
        }),
        1,
      )
    },
  )

  await t.test(
    'queued settings update rechecks owner rights after acquiring the lock',
    async () => {
      const org = await workspace(
        'queued',
        { userId: first.id, role: 'owner' },
        { userId: second.id, role: 'owner' },
      )
      const { response } = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${org.id}::uuid FOR UPDATE`
        const response = request(org.id, '', first, 'PATCH', {
          name: 'Stale write',
        })
        let blocked = false
        for (let i = 0; i < 100 && !blocked; i++) {
          const [activity] = await db.$queryRaw<{ blocked: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity
            WHERE wait_event_type = 'Lock' AND query LIKE '%SELECT id FROM organizations%'
          ) AS blocked
        `
          blocked = activity.blocked
          if (!blocked) await delay(20)
        }
        assert(
          blocked,
          'Expected the settings transaction to wait behind the organization lock',
        )
        await tx.membership.update({
          where: {
            tenantId_id: { tenantId: org.id, id: member(org, first.id) },
          },
          data: { role: 'viewer' },
        })
        return { response }
      })
      assert.equal((await response).status, 403)
      assert.equal(
        (await db.organization.findUniqueOrThrow({ where: { id: org.id } }))
          .name,
        org.name,
      )
      const updated = await request(org.id, '', second, 'PATCH', {
        description: null,
      })
      assert.equal(updated.status, 200)
      assert.deepEqual(
        organizationResponseSchema.parse(await updated.json()).organization,
        {
          id: org.id,
          name: org.name,
          description: null,
          role: 'owner',
        },
      )
    },
  )

  await t.test(
    'a failed transaction leaves settings intact and releases the organization lock',
    async () => {
      const org = await workspace('rollback', {
        userId: first.id,
        role: 'owner',
      })
      // Bypass HTTP validation to exercise a real PostgreSQL write failure.
      await assert.rejects(
        organizations.updateSettings(org.id, first.id, {
          name: 'x'.repeat(201),
          description: 'Must roll back',
        }),
        (error: unknown) =>
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2000',
      )
      const saved = await db.organization.findUniqueOrThrow({
        where: { id: org.id },
      })
      assert.equal(saved.name, org.name)
      assert.equal(saved.description, org.description)
      assert.equal(
        (await request(org.id, '', first, 'PATCH', { name: 'After rollback' }))
          .status,
        200,
      )
    },
  )
})
