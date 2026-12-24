import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { buffer } from 'node:stream/consumers'
import {
  templateListResponseSchema,
  templateResponseSchema,
  type MembershipRole,
} from '@pactly/contracts'
import { createDatabase, type Prisma } from '@pactly/database'
import { createApp } from '../src/app.js'
import { readStorageEnv } from '../src/config/storage-env.js'
import { hashPassword } from '../src/auth/credentials.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import { createOrganizationRouter } from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'
import { createStorage, storageKey } from '../src/storage/storage-service.js'
import { createTemplateService } from '../src/templates/service.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)
const origin = 'https://app.example.com'
const maxPdfBytes = 20 * 1024 * 1024
// A new bucket name keeps the suite away from existing objects.
const storageEnv = readStorageEnv({
  S3_ENDPOINT: process.env.TEST_S3_ENDPOINT,
  S3_REGION: 'us-east-1',
  S3_BUCKET: `pactly-test-${randomUUID()}`,
  S3_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY,
})

test('templates with PostgreSQL and RustFS', async (t) => {
  const db = createDatabase(url)
  const prefix = `templates-${randomUUID()}`
  const organizationIds: string[] = []
  const sessions = createSessionService(db, randomBytes(32))
  const storage = createStorage(storageEnv)
  // Subtests replace these methods to observe or fail individual uploads.
  const uploads = { ...storage }
  const templates = createTemplateService(db, uploads)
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
      storage.close()
      await db.$disconnect()
    }
  })
  await once(server, 'listening')
  await storage.initializeBucket()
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
  function create(tenantId: string, body: FormData | object, cookie?: string) {
    const form = body instanceof FormData
    return fetch(`${base}/organizations/${tenantId}/templates`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Pactly-CSRF': '1',
        ...(!form && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
      },
      body: form ? body : JSON.stringify(body),
    })
  }
  function pdfForm(
    content: Buffer<ArrayBuffer> = Buffer.from('%PDF-1.4 fixture'),
    filename = 'agreement.pdf',
  ) {
    const form = new FormData()
    form.set('sourceType', 'pdf')
    form.set('name', 'Reference PDF')
    form.set('file', new Blob([content], { type: 'application/pdf' }), filename)
    return form
  }
  async function stored(tenantId: string, objectId: string) {
    const object = await storage.getObject(tenantId, objectId)
    return object && { ...object, body: await buffer(object.body) }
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

  const text = {
    sourceType: 'text',
    name: '  Reference text  ',
    description: 'Pasted',
    contentText: 'Reference agreement',
  }

  await t.test(
    'owners and editors create a text template with its first version',
    async () => {
      const org = await workspace(
        'text',
        { userId: owner.id, role: 'owner' },
        { userId: editor.id, role: 'editor' },
      )
      const form = new FormData()
      for (const [key, value] of Object.entries(text)) form.set(key, value)
      for (const [actor, body] of [
        [owner, text],
        [editor, form],
      ] as const) {
        const response = await create(org.id, body, actor.cookie)
        assert.equal(response.status, 201)
        const json: unknown = await response.json()
        const { template } = templateResponseSchema.parse(json)
        assert.deepEqual(json, { template })
        assert.equal(template.name, 'Reference text')
        assert.equal(template.createdById, actor.id)
        assert(template.latestVersion)
        const saved = await db.templateVersion.findUniqueOrThrow({
          where: { id: template.latestVersion.id },
        })
        assert.equal(saved.tenantId, org.id)
        assert.equal(saved.templateId, template.id)
        assert.equal(saved.versionNumber, 1)
        assert.equal(saved.sourceType, 'text')
        assert.equal(saved.contentText, 'Reference agreement')
        assert.equal(saved.storageKey, null)
        assert.equal(saved.processingStatus, 'completed')
      }
    },
  )

  await t.test(
    'a PDF up to 20 MB is stored privately for its organization',
    async () => {
      const org = await workspace('pdf', { userId: editor.id, role: 'editor' })
      const content = Buffer.alloc(maxPdfBytes)
      content.write('%PDF-1.4')
      const response = await create(
        org.id,
        pdfForm(content, 'Accord Montréal.pdf'),
        editor.cookie,
      )
      assert.equal(response.status, 201)
      const json: unknown = await response.json()
      const { template } = templateResponseSchema.parse(json)
      // The parsed shape has no storage key, so equality proves none leaked.
      assert.deepEqual(json, { template })
      const version = template.latestVersion
      assert(version)
      assert.equal(version.originalFilename, 'Accord Montréal.pdf')
      assert.equal(version.processingStatus, 'pending')
      const saved = await db.templateVersion.findUniqueOrThrow({
        where: { id: version.id },
      })
      assert.equal(saved.storageKey, storageKey(org.id, version.id))
      const object = await stored(org.id, version.id)
      assert(object)
      assert.equal(object.contentType, 'application/pdf')
      assert(object.body.equals(content))
    },
  )

  await t.test(
    'invalid input is rejected before anything is saved',
    async (c) => {
      const org = await workspace('invalid', {
        userId: owner.id,
        role: 'owner',
      })
      const put = c.mock.method(uploads, 'putObject')
      const withoutFile = pdfForm()
      withoutFile.delete('file')
      const textWithFile = pdfForm()
      textWithFile.set('sourceType', 'text')
      textWithFile.set('contentText', 'Text')
      const twoFiles = pdfForm()
      twoFiles.append('file', new Blob(['%PDF-']), 'second.pdf')
      const oversized = Buffer.alloc(maxPdfBytes + 1)
      oversized.write('%PDF-1.4')
      for (const [label, body, status] of [
        ['blank name', { ...text, name: ' ' }, 400],
        ['long name', { ...text, name: 'x'.repeat(251) }, 400],
        ['NUL character', { ...text, contentText: 'a\u0000b' }, 400],
        ['missing text', { sourceType: 'text', name: 'Text' }, 400],
        ['client tenant', { ...text, tenantId: randomUUID() }, 400],
        ['unsupported source', { ...text, sourceType: 'rich_text' }, 400],
        ['JSON PDF', { sourceType: 'pdf', name: 'PDF' }, 400],
        ['missing file', withoutFile, 400],
        ['text with file', textWithFile, 400],
        ['two files', twoFiles, 400],
        ['empty file', pdfForm(Buffer.alloc(0)), 400],
        ['wrong content', pdfForm(Buffer.from('not a PDF')), 400],
        ['long filename', pdfForm(undefined, 'x'.repeat(256)), 400],
        ['oversized file', pdfForm(oversized), 413],
      ] as const) {
        const response = await create(org.id, body, owner.cookie)
        assert.equal(response.status, status, label)
      }
      assert.equal(put.mock.callCount(), 0)
      assert.equal(await db.template.count({ where: { tenantId: org.id } }), 0)
    },
  )

  await t.test(
    'only owners and editors of the organization can create templates',
    async (c) => {
      const org = await workspace(
        'create-denied',
        { userId: owner.id, role: 'owner' },
        { userId: viewer.id, role: 'viewer' },
      )
      await workspace('elsewhere', { userId: outsider.id, role: 'owner' })
      const put = c.mock.method(uploads, 'putObject')
      for (const [cookie, status] of [
        [undefined, 401],
        [viewer.cookie, 403],
        [outsider.cookie, 404],
      ] as const) {
        assert.equal((await create(org.id, text, cookie)).status, status)
        assert.equal((await create(org.id, pdfForm(), cookie)).status, status)
      }
      assert.equal(put.mock.callCount(), 0)
      assert.equal(await db.template.count({ where: { tenantId: org.id } }), 0)
    },
  )

  await t.test('a failed upload saves no template', async (c) => {
    const org = await workspace('storage-down', {
      userId: owner.id,
      role: 'owner',
    })
    // RustFS itself rejects writes to a bucket that does not exist.
    const broken = createStorage({
      ...storageEnv,
      S3_BUCKET: `pactly-missing-${randomUUID()}`,
    })
    c.after(() => broken.close())
    c.mock.method(uploads, 'putObject', broken.putObject)
    const response = await create(org.id, pdfForm(), owner.cookie)
    assert.equal(response.status, 500)
    assert.deepEqual(await response.json(), { error: 'Internal server error' })
    assert.equal(await db.template.count({ where: { tenantId: org.id } }), 0)
  })

  await t.test(
    'access revoked during an upload saves nothing and removes the object',
    async (c) => {
      const org = await workspace('revoked', {
        userId: editor.id,
        role: 'editor',
      })
      let objectId = ''
      c.mock.method(
        uploads,
        'putObject',
        async (...args: Parameters<typeof storage.putObject>) => {
          const key = await storage.putObject(...args)
          objectId = args[1]
          assert(await stored(org.id, objectId))
          await db.membership.update({
            where: { tenantId_userId: { tenantId: org.id, userId: editor.id } },
            data: { role: 'viewer' },
          })
          return key
        },
      )
      const response = await create(org.id, pdfForm(), editor.cookie)
      assert.equal(response.status, 403)
      assert.equal(await db.template.count({ where: { tenantId: org.id } }), 0)
      assert(objectId)
      assert.equal(await stored(org.id, objectId), undefined)
    },
  )

  await t.test(
    'a commit that reports failure keeps the PDF its version refers to',
    async () => {
      const org = await workspace('lost-commit', {
        userId: owner.id,
        role: 'owner',
      })
      const lostReply = new Proxy(db, {
        get(target, property) {
          if (property !== '$transaction')
            return Reflect.get(target, property) as unknown
          return async (run: (tx: Prisma.TransactionClient) => unknown) => {
            await target.$transaction(async (tx) => run(tx))
            throw new Error('Fixture connection loss')
          }
        },
      })
      await assert.rejects(
        createTemplateService(lostReply, storage).create(
          org.id,
          owner.id,
          { sourceType: 'pdf', name: 'Committed' },
          { buffer: Buffer.from('%PDF-1.4'), originalname: 'committed.pdf' },
        ),
        /Fixture connection loss/,
      )
      const saved = await db.templateVersion.findFirstOrThrow({
        where: { tenantId: org.id },
      })
      assert(await stored(org.id, saved.id))
    },
  )
})
