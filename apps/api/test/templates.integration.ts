import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import {
  templateListResponseSchema,
  type MembershipRole,
} from '@pactly/contracts'
import { createDatabase, type Prisma } from '@pactly/database'
import { createApp } from '../src/app.js'
import { hashPassword } from '../src/auth/credentials.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import { createOrganizationRouter } from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'
import { createTemplateService } from '../src/templates/service.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)
const origin = 'https://app.example.com'

test('template listing with PostgreSQL', async (t) => {
  const db = createDatabase(url)
  const prefix = `templates-${randomUUID()}`
  const organizationIds: string[] = []
  const sessions = createSessionService(db, randomBytes(32))
  const templates = createTemplateService(db)
  const auth = createAuthRoutes(
    sessions,
    { origin, secure: true },
    createRegistrationService(db, async () => {}),
  )
  const server = createApp(
    async () => true,
    auth,
    createOrganizationRouter(
      createOrganizationService(db),
      sessions,
      undefined,
      undefined,
      templates,
    ),
  ).listen(0, '127.0.0.1')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      const ids = { in: organizationIds }
      await db.$transaction([
        db.templateVersion.deleteMany({ where: { tenantId: ids } }),
        db.template.deleteMany({ where: { tenantId: ids } }),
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
  const password = 'template integration password'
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
  const [owner, editor, viewer, outsider] = await Promise.all(
    ['owner', 'editor', 'viewer', 'outsider'].map(user),
  )

  async function workspace(
    name: string,
    ...members: { userId: string; role: MembershipRole }[]
  ) {
    const organization = await db.organization.create({
      data: {
        name: `${prefix}-${name}`,
        memberships: { create: members },
      },
    })
    organizationIds.push(organization.id)
    return organization
  }
  function template(
    tenantId: string,
    name: string,
    data: Partial<Prisma.TemplateUncheckedCreateInput> = {},
  ) {
    return db.template.create({
      data: { tenantId, name, createdById: owner.id, ...data },
    })
  }
  function version(
    tenantId: string,
    templateId: string,
    versionNumber: number,
    data: Partial<Prisma.TemplateVersionUncheckedCreateInput> = {},
  ) {
    return db.templateVersion.create({
      data: {
        tenantId,
        templateId,
        versionNumber,
        sourceType: 'text',
        contentText: 'private-content',
        createdById: owner.id,
        ...data,
      },
    })
  }
  function request(tenantId: string, cookie?: string) {
    return fetch(`${base}/organizations/${tenantId}/templates`, {
      headers: { Origin: origin, ...(cookie && { Cookie: cookie }) },
    })
  }
  async function names(tenantId: string, cookie: string) {
    const response = await request(tenantId, cookie)
    assert.equal(response.status, 200)
    const body = templateListResponseSchema.parse(await response.json())
    return body.templates.map(({ name }) => name)
  }

  await t.test(
    'every member role sees current templates with only the latest version metadata',
    async () => {
      const org = await workspace(
        'access',
        { userId: owner.id, role: 'owner' },
        { userId: editor.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      )
      const services = await template(org.id, 'Services agreement')
      const nda = await template(org.id, 'NDA', {
        description: 'Mutual NDA',
      })
      await template(org.id, 'Deleted', { deletedAt: new Date() })
      // Insertion order differs from version order.
      await version(org.id, nda.id, 2)
      const latest = await version(org.id, nda.id, 10, {
        sourceType: 'pdf',
        storageKey: `organizations/${org.id}/private-object`,
        originalFilename: 'nda.pdf',
        processingStatus: 'failed',
        errorMessage: 'private-error',
        createdById: editor.id,
      })
      await version(org.id, nda.id, 1)

      for (const actor of [owner, editor, viewer]) {
        const response = await request(org.id, actor.cookie)
        assert.equal(response.status, 200)
        // An exact match also proves that no private field is returned.
        assert.deepEqual(await response.json(), {
          templates: [
            {
              id: nda.id,
              name: 'NDA',
              description: 'Mutual NDA',
              createdById: owner.id,
              createdAt: nda.createdAt.toISOString(),
              updatedAt: nda.updatedAt.toISOString(),
              latestVersion: {
                id: latest.id,
                versionNumber: 10,
                sourceType: 'pdf',
                originalFilename: 'nda.pdf',
                processingStatus: 'failed',
                createdById: editor.id,
                createdAt: latest.createdAt.toISOString(),
              },
            },
            {
              id: services.id,
              name: 'Services agreement',
              description: null,
              createdById: owner.id,
              createdAt: services.createdAt.toISOString(),
              updatedAt: services.updatedAt.toISOString(),
              latestVersion: null,
            },
          ],
        })
      }
    },
  )

  await t.test(
    'an organization without current templates returns an empty list',
    async () => {
      const org = await workspace('empty', { userId: owner.id, role: 'owner' })
      const empty = await request(org.id, owner.cookie)
      assert.equal(empty.status, 200)
      assert.deepEqual(await empty.json(), { templates: [] })
      await template(org.id, 'Deleted', { deletedAt: new Date() })
      assert.deepEqual(await names(org.id, owner.cookie), [])
    },
  )

  await t.test(
    'listing requires a valid session and a current membership',
    async () => {
      const org = await workspace(
        'denied',
        { userId: owner.id, role: 'owner' },
        { userId: viewer.id, role: 'viewer' },
      )
      await template(org.id, 'Private')
      assert.equal((await request(org.id)).status, 401)
      assert.equal(
        (await request(org.id, `${accessCookie}=invalid`)).status,
        401,
      )
      assert.equal((await request('not-a-uuid', owner.cookie)).status, 400)
      // Inaccessible and missing organizations are indistinguishable.
      for (const id of [org.id, randomUUID()]) {
        const response = await request(id, outsider.cookie)
        assert.equal(response.status, 404)
        assert.deepEqual(await response.json(), {
          error: 'Organization not found',
        })
      }

      assert.deepEqual(await names(org.id, viewer.cookie), ['Private'])
      await db.membership.delete({
        where: { tenantId_userId: { tenantId: org.id, userId: viewer.id } },
      })
      assert.equal((await request(org.id, viewer.cookie)).status, 404)
      await db.organization.update({
        where: { id: org.id },
        data: { deletedAt: new Date() },
      })
      assert.equal((await request(org.id, owner.cookie)).status, 404)
    },
  )

  await t.test('templates stay inside their organization', async () => {
    const first = await workspace(
      'first',
      { userId: owner.id, role: 'owner' },
      { userId: editor.id, role: 'editor' },
    )
    const second = await workspace(
      'second',
      { userId: outsider.id, role: 'owner' },
      { userId: editor.id, role: 'viewer' },
    )
    await template(first.id, 'First only')
    await template(second.id, 'Second only')

    // A member of both organizations sees only the requested one.
    assert.deepEqual(await names(first.id, editor.cookie), ['First only'])
    assert.deepEqual(await names(second.id, editor.cookie), ['Second only'])
    assert.equal((await request(second.id, owner.cookie)).status, 404)
    assert.equal((await request(first.id, outsider.cookie)).status, 404)
    // The query checks membership itself, independently of the route middleware.
    assert.deepEqual(await templates.list(first.id, outsider.id), [])
  })
})
