import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import {
  acceptInvitationResponseSchema,
  invitationResponseSchema,
  invitationsResponseSchema,
  registerFromInvitationResponseSchema,
  type MembershipRole,
} from '@pactly/contracts'
import { createDatabase } from '@pactly/database'
import { createApp } from '../src/app.js'
import { digestToken, hashPassword } from '../src/auth/credentials.js'
import { createMailer } from '../src/auth/registration-mail.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import { createInvitationService } from '../src/organizations/invitation-service.js'
import { createOrganizationRouter } from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'
import { mailbox, mailSmtp, readMailCode } from './mailpit.js'

const origin = 'https://app.example.com'
const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)
const password = 'invitation fixture password'

test('organization invitations with PostgreSQL and Mailpit', async (t) => {
  const db = createDatabase(url)
  const prefix = `invite-${randomUUID()}`
  const email = (suffix: string) => `${prefix}-${suffix}@example.com`
  const sessions = createSessionService(db, randomBytes(32))
  const invitations = createInvitationService(db, createMailer(mailSmtp))
  async function startServer(context: typeof t) {
    const auth = createAuthRoutes(
      sessions,
      { origin, secure: true },
      createRegistrationService(db, async () => {}),
      invitations,
    )
    const organizations = createOrganizationRouter(
      createOrganizationService(db),
      sessions,
      invitations,
    )
    const server = createApp(async () => true, auth, organizations).listen(
      0,
      '127.0.0.1',
    )
    context.after(async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    })
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    return `http://127.0.0.1:${address.port}`
  }
  const base = await startServer(t)
  t.after(async () => {
    try {
      const filter = { name: { startsWith: prefix } }
      await db.$transaction([
        db.invitation.deleteMany({ where: { organization: filter } }),
        db.membership.deleteMany({ where: { organization: filter } }),
        db.organization.deleteMany({ where: filter }),
        db.user.deleteMany({ where: { email: { startsWith: prefix } } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })
  const passwordHash = await hashPassword(password)

  async function account(name: string, verified = true) {
    const user = await db.user.create({
      data: {
        email: email(name),
        name,
        passwordHash,
        emailVerifiedAt: verified ? new Date() : null,
      },
    })
    const session = await sessions.login(
      user.email,
      password,
      undefined,
      undefined,
    )
    assert(session)
    return { user, cookie: `${accessCookie}=${session.accessToken}` }
  }
  const [owner, outsider, editor, recipient, legacy] = await Promise.all([
    account('owner'),
    account('outsider'),
    account('editor'),
    account('recipient'),
    account('legacy', false),
  ])
  const org = await db.organization.create({
    data: {
      name: `${prefix}-main`,
      memberships: {
        create: [
          { userId: owner.user.id, role: 'owner' },
          { userId: editor.user.id, role: 'editor' },
        ],
      },
    },
  })
  const other = await db.organization.create({
    data: {
      name: `${prefix}-other`,
      memberships: { create: { userId: outsider.user.id, role: 'owner' } },
    },
  })
  const path = `/organizations/${org.id}/invitations`
  const otherPath = `/organizations/${other.id}/invitations`
  const acceptPath = '/auth/invitations/accept'
  const registerPath = '/auth/invitations/register'
  const profile = {
    name: 'Invited user',
    password: 'recipient chosen password',
  }

  function request(
    pathname: string,
    method: string,
    cookie?: string,
    body?: object,
    csrf = true,
    originUrl = base,
  ) {
    return fetch(originUrl + pathname, {
      method,
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        ...(cookie && { Cookie: cookie }),
        ...(csrf && { 'X-Pactly-CSRF': '1' }),
      },
      body: JSON.stringify(body),
    })
  }
  function member(tenantId: string, userId: string) {
    return db.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    })
  }
  async function issue(
    recipient: string,
    role: MembershipRole,
    previous?: string,
  ) {
    const response = await request(path, 'POST', owner.cookie, {
      email: recipient,
      role,
    })
    assert.equal(response.status, 201)
    const body: unknown = await response.json()
    const { invitation } = invitationResponseSchema.parse(body)
    assert.deepEqual(body, { invitation })
    const token = await readMailCode(invitation.email, 'Invitation', previous)
    return { ...invitation, token }
  }

  await t.test(
    'only Owners can manage invitations, with tenant scoping and CSRF',
    async () => {
      assert.equal((await request(path, 'GET')).status, 401)
      assert.equal((await request(path, 'GET', outsider.cookie)).status, 404)
      assert.equal((await request(path, 'GET', editor.cookie)).status, 403)
      assert.equal(
        (
          await request(path, 'POST', editor.cookie, {
            email: email('blocked'),
            role: 'viewer',
          })
        ).status,
        403,
      )
      assert.equal(
        (
          await request(
            path,
            'POST',
            owner.cookie,
            { email: email('blocked'), role: 'viewer' },
            false,
          )
        ).status,
        403,
      )
      assert.equal((await request(otherPath, 'GET', owner.cookie)).status, 404)
      const untrusted = await fetch(base + registerPath, {
        method: 'POST',
        headers: {
          Origin: 'https://untrusted.example.com',
          'X-Pactly-CSRF': '1',
        },
      })
      assert.equal(untrusted.status, 403)
      assert.equal(untrusted.headers.get('Access-Control-Allow-Origin'), null)
    },
  )

  await t.test(
    'concurrent creation sends one code and only the verified recipient can accept',
    async () => {
      const recipientEmail = recipient.user.email
      const responses = await Promise.all(
        [recipientEmail, ` ${recipientEmail.toUpperCase()} `].map((email) =>
          request(path, 'POST', owner.cookie, { email, role: 'editor' }),
        ),
      )
      assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409])
      const created = responses.find(({ status }) => status === 201)
      assert(created)
      const { invitation } = invitationResponseSchema.parse(
        await created.json(),
      )
      assert.equal(invitation.email, recipientEmail)
      assert.equal(invitation.status, 'pending')
      assert(
        Math.abs(
          Date.parse(invitation.expiresAt) -
            Date.parse(invitation.createdAt) -
            604800000,
        ) < 1000,
      )
      const token = await readMailCode(recipientEmail, 'Invitation')
      assert.equal((await mailbox(recipientEmail)).length, 1)
      assert.equal(
        (
          await db.invitation.findUniqueOrThrow({
            where: { id: invitation.id },
          })
        ).tokenHash,
        digestToken(token),
      )
      assert.equal(
        (
          await request(
            `${otherPath}/${invitation.id}`,
            'DELETE',
            outsider.cookie,
          )
        ).status,
        404,
      )
      assert.equal(
        (await request(`${path}/${invitation.id}`, 'DELETE', editor.cookie))
          .status,
        403,
      )
      const otherList = await request(otherPath, 'GET', outsider.cookie)
      assert.deepEqual(await otherList.json(), { invitations: [] })
      assert.equal(
        (await request(acceptPath, 'POST', undefined, { token })).status,
        401,
      )
      assert.equal(
        (await request(acceptPath, 'POST', outsider.cookie, { token })).status,
        403,
      )

      const attempts = await Promise.all(
        Array.from({ length: 2 }, () =>
          request(acceptPath, 'POST', recipient.cookie, { token }),
        ),
      )
      assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 400])
      const accepted = attempts.find(({ status }) => status === 200)
      assert(accepted)
      assert.deepEqual(
        acceptInvitationResponseSchema.parse(await accepted.json()),
        { organizationId: org.id, role: 'editor' },
      )
      assert.equal((await member(org.id, recipient.user.id))?.role, 'editor')
      assert.equal(await member(other.id, recipient.user.id), null)
      assert.equal(
        (await request(acceptPath, 'POST', recipient.cookie, { token })).status,
        400,
      )
      assert.equal(
        (
          await request(path, 'POST', owner.cookie, {
            email: recipientEmail,
            role: 'owner',
          })
        ).status,
        409,
      )
      const list = await request(path, 'GET', owner.cookie)
      const body: unknown = await list.json()
      const parsed = invitationsResponseSchema.parse(body)
      assert.deepEqual(body, parsed)
      assert.equal(
        parsed.invitations.find(({ id }) => id === invitation.id)?.status,
        'accepted',
      )
    },
  )

  await t.test(
    'an invitation never overwrites a membership that already exists',
    async () => {
      const { token } = await issue(outsider.user.email, 'owner')
      const membership = await db.membership.create({
        data: { tenantId: org.id, userId: outsider.user.id, role: 'viewer' },
      })
      const response = await request(acceptPath, 'POST', outsider.cookie, {
        token,
      })
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), {
        organizationId: org.id,
        role: 'viewer',
      })
      assert.deepEqual(await member(org.id, outsider.user.id), membership)
      assert.equal((await member(other.id, outsider.user.id))?.role, 'owner')
      assert.equal((await request(path, 'GET', outsider.cookie)).status, 403)
    },
  )

  await t.test(
    'a legacy account cannot use an invitation to gain access or replace credentials',
    async () => {
      const { id, token } = await issue(legacy.user.email, 'viewer')
      assert.equal(
        (await request(acceptPath, 'POST', legacy.cookie, { token })).status,
        403,
      )
      assert.equal(
        (await request(registerPath, 'POST', undefined, { token, ...profile }))
          .status,
        409,
      )
      assert.deepEqual(
        await db.user.findUniqueOrThrow({ where: { id: legacy.user.id } }),
        legacy.user,
      )
      assert.equal(await member(org.id, legacy.user.id), null)
      assert.equal(
        (await db.invitation.findUniqueOrThrow({ where: { id } })).acceptedAt,
        null,
      )
    },
  )

  await t.test(
    'concurrent invited registration creates one verified user in the inviting organization',
    async () => {
      const { token } = await issue(email('new'), 'viewer')
      assert.equal(
        (
          await request(registerPath, 'POST', undefined, {
            token,
            ...profile,
            email: email('wrong'),
          })
        ).status,
        400,
      )
      const outcomes = await Promise.all(
        Array.from({ length: 2 }, () =>
          request(registerPath, 'POST', undefined, { token, ...profile }),
        ),
      )
      assert.deepEqual(outcomes.map(({ status }) => status).sort(), [201, 400])
      const winner = outcomes.find(({ status }) => status === 201)
      assert(winner)
      assert.equal(winner.headers.getSetCookie().length, 0)
      const result = registerFromInvitationResponseSchema.parse(
        await winner.json(),
      )
      assert.equal(result.user.email, email('new'))
      assert.deepEqual([result.organizationId, result.role], [org.id, 'viewer'])
      assert.equal(
        await db.organization.count({
          where: { memberships: { some: { userId: result.user.id } } },
        }),
        1,
      )
      assert(
        (await db.user.findUniqueOrThrow({ where: { id: result.user.id } }))
          .emailVerifiedAt,
      )
      assert.equal((await member(org.id, result.user.id))?.role, 'viewer')
      assert(
        await sessions.login(
          result.user.email,
          profile.password,
          undefined,
          undefined,
        ),
      )
    },
  )

  await t.test(
    'deleted organizations reject both redemption paths without consuming invitations',
    async (context) => {
      // Keep these requests outside the main suite's rate-limit assertion.
      const isolated = await startServer(context)
      const post = (path: string, cookie: string | undefined, body: object) =>
        request(path, 'POST', cookie, body, true, isolated)
      const tenant = await db.organization.create({
        data: {
          name: `${prefix}-deleted`,
          memberships: { create: { userId: owner.user.id, role: 'owner' } },
        },
      })
      const existing = await account('deleted-recipient')
      const newcomer = email('deleted-newcomer')
      const issued = await Promise.all(
        [existing.user.email, newcomer].map(async (address) => {
          const response = await post(
            `/organizations/${tenant.id}/invitations`,
            owner.cookie,
            { email: address, role: 'viewer' },
          )
          assert.equal(response.status, 201)
          return readMailCode(address, 'Invitation')
        }),
      )
      await db.organization.update({
        where: { id: tenant.id },
        data: { deletedAt: new Date() },
      })
      for (const response of [
        await post(acceptPath, existing.cookie, {
          token: issued[0],
        }),
        await post(registerPath, undefined, {
          token: issued[1],
          ...profile,
        }),
      ]) {
        assert.equal(response.status, 400)
        assert.deepEqual(await response.json(), {
          error: 'Invalid or unavailable invitation',
        })
      }
      assert.equal(
        await db.invitation.count({
          where: { tenantId: tenant.id, acceptedAt: null },
        }),
        2,
      )
      assert.equal(await member(tenant.id, existing.user.id), null)
      assert.equal(
        await db.user.findUnique({ where: { email: newcomer } }),
        null,
      )
    },
  )

  await t.test(
    'expired and revoked invitations cannot be redeemed',
    async () => {
      const first = await issue(email('lifecycle'), 'viewer')
      await db.invitation.update({
        where: { id: first.id },
        data: { createdAt: new Date(0), expiresAt: new Date(1) },
      })
      assert.equal(
        (
          await request(registerPath, 'POST', undefined, {
            token: first.token,
            ...profile,
          })
        ).status,
        400,
      )
      const replacement = await issue(email('lifecycle'), 'editor', first.token)
      assert.equal(
        (await request(`${path}/${replacement.id}`, 'DELETE', owner.cookie))
          .status,
        204,
      )
      assert.equal(
        (await request(`${path}/${replacement.id}`, 'DELETE', owner.cookie))
          .status,
        409,
      )
      assert.equal(
        (
          await request(registerPath, 'POST', undefined, {
            token: replacement.token,
            ...profile,
          })
        ).status,
        400,
      )
      const listed = invitationsResponseSchema.parse(
        await (await request(path, 'GET', owner.cookie)).json(),
      )
      const statuses = new Map(
        listed.invitations.map(({ id, status }) => [id, status]),
      )
      assert.equal(statuses.get(first.id), 'expired')
      assert.equal(statuses.get(replacement.id), 'revoked')
    },
  )

  await t.test(
    'a failed signup rolls back invitation consumption, account and membership',
    async (context) => {
      const { id, token } = await issue(email('rollback'), 'editor')
      const validation = context.mock.method(
        registerFromInvitationResponseSchema,
        'parse',
        () => {
          throw new Error('Fixture response validation failure')
        },
      )
      assert.equal(
        (await request(registerPath, 'POST', undefined, { token, ...profile }))
          .status,
        500,
      )
      assert.equal(validation.mock.callCount(), 1)
      validation.mock.restore()
      assert.equal(
        await db.user.count({ where: { email: email('rollback') } }),
        0,
      )
      assert.equal(
        await db.membership.count({
          where: { tenantId: org.id, user: { email: email('rollback') } },
        }),
        0,
      )
      assert.equal(
        (await db.invitation.findUniqueOrThrow({ where: { id } })).acceptedAt,
        null,
      )
      assert.equal(
        (await request(registerPath, 'POST', undefined, { token, ...profile }))
          .status,
        201,
      )
    },
  )

  await t.test(
    'revocation and redemption are serialized on the organization lock',
    async () => {
      const { id, token } = await issue(email('race'), 'viewer')
      const [revoked, accepted] = await Promise.all([
        request(`${path}/${id}`, 'DELETE', owner.cookie),
        request(registerPath, 'POST', undefined, { token, ...profile }),
      ])
      const record = await db.invitation.findUniqueOrThrow({ where: { id } })
      if (revoked.status === 204) {
        assert.equal(accepted.status, 400)
        assert(record.revokedAt)
        assert.equal(record.acceptedAt, null)
        assert.equal(
          await db.user.count({ where: { email: email('race') } }),
          0,
        )
      } else {
        assert.equal(revoked.status, 409)
        assert.equal(accepted.status, 201)
        assert(record.acceptedAt)
        assert.equal(record.revokedAt, null)
      }
      assert.equal(
        (
          await request(path, 'POST', owner.cookie, {
            email: email('limited'),
            role: 'viewer',
          })
        ).status,
        429,
      )
    },
  )
})
