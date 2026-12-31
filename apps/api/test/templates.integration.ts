import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { setTimeout as delay } from 'node:timers/promises'
import {
  templateDetailResponseSchema,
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
import { createTemplateRouter } from '../src/templates/router.js'
import { createTemplateService } from '../src/templates/service.js'
import { malformedPdf, pdf } from './pdf-fixture.js'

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
  const organizations = createOrganizationService(db)
  const server = createApp(
    async () => true,
    auth,
    createOrganizationRouter(
      organizations,
      sessions,
      undefined,
      undefined,
      createTemplateRouter(organizations, templates),
    ),
  ).listen(0, '127.0.0.1')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      const ids = { in: organizationIds }
      await db.$transaction([
        db.templateDocumentVersion.deleteMany({ where: { tenantId: ids } }),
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
    data: Partial<Prisma.TemplateDocumentVersionUncheckedCreateInput> = {},
  ) {
    return db.templateDocumentVersion.create({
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
  function send(
    method: string,
    tenantId: string,
    path: string,
    cookie?: string,
    body?: FormData | object,
  ) {
    const form = body instanceof FormData
    return fetch(`${base}/organizations/${tenantId}/templates${path}`, {
      method,
      headers: {
        Origin: origin,
        'X-Pactly-CSRF': '1',
        ...(!form && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
      },
      body: form ? body : JSON.stringify(body),
    })
  }
  function create(tenantId: string, body: FormData | object, cookie?: string) {
    return send('POST', tenantId, '', cookie, body)
  }
  async function created(tenantId: string, body: FormData | object) {
    const response = await create(tenantId, body, owner.cookie)
    assert.equal(response.status, 201)
    return templateResponseSchema.parse(await response.json()).template
  }
  function pdfChange(version: number, content: string) {
    const form = new FormData()
    form.set('version', String(version))
    form.set('file', new Blob([content]), 'revised.pdf')
    return form
  }
  function pdfForm(
    content: Buffer<ArrayBuffer> = Buffer.from(pdf('fixture')),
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
              version: 1,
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
              version: 1,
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
        const saved = await db.templateDocumentVersion.findUniqueOrThrow({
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
    'multipart line breaks count once and are stored as entered',
    async () => {
      const org = await workspace('lines', { userId: owner.id, role: 'owner' })
      // FormData sends each line break as CRLF, as browsers do.
      const entered = ('a'.repeat(79) + '\n').repeat(2499) + 'a'.repeat(80)
      assert.equal(entered.length, 200_000)
      const form = new FormData()
      for (const [key, value] of Object.entries({
        ...text,
        contentText: entered,
      }))
        form.set(key, value)
      const target = await created(org.id, form)
      const content = async () => {
        const path = `/${target.id}`
        const response = await send('GET', org.id, path, owner.cookie)
        return templateDetailResponseSchema.parse(await response.json())
      }
      assert.equal((await content()).contentText, entered)

      // Sending the same text again adds no version.
      const same = new FormData()
      same.set('version', String(target.version))
      same.set('contentText', entered)
      const response = await send(
        'PATCH',
        org.id,
        `/${target.id}`,
        owner.cookie,
        same,
      )
      assert.equal(response.status, 200)
      const unchanged = (await content()).template
      assert.equal(unchanged.version, target.version + 1)
      assert.equal(unchanged.latestVersion?.versionNumber, 1)

      form.set('contentText', entered + 'a')
      assert.equal((await create(org.id, form, owner.cookie)).status, 400)
    },
  )

  await t.test(
    'a PDF up to 20 MB is stored privately for its organization',
    async () => {
      const org = await workspace('pdf', { userId: editor.id, role: 'editor' })
      const padding = maxPdfBytes - pdf('').length
      const content = Buffer.from(pdf(' '.repeat(padding)))
      assert.equal(content.length, maxPdfBytes)
      const response = await create(
        org.id,
        pdfForm(content, 'Accord Montréal.pdf'),
        editor.cookie,
      )
      assert.equal(response.status, 201, await response.clone().text())
      const json: unknown = await response.json()
      const { template } = templateResponseSchema.parse(json)
      // The parsed shape has no storage key, so equality proves none leaked.
      assert.deepEqual(json, { template })
      const version = template.latestVersion
      assert(version)
      assert.equal(version.originalFilename, 'Accord Montréal.pdf')
      assert.equal(version.processingStatus, 'pending')
      const saved = await db.templateDocumentVersion.findUniqueOrThrow({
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
      const malformed = await create(
        org.id,
        pdfForm(Buffer.from(malformedPdf)),
        owner.cookie,
      )
      assert.equal(malformed.status, 400)
      assert.deepEqual(await malformed.json(), {
        error: 'Upload a valid PDF file',
      })
      assert.equal(put.mock.callCount(), 0)
      const withoutFile = pdfForm()
      withoutFile.delete('file')
      const textWithFile = pdfForm()
      textWithFile.set('sourceType', 'text')
      textWithFile.set('contentText', 'Text')
      const twoFiles = pdfForm()
      twoFiles.append('file', new Blob([pdf('second')]), 'second.pdf')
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
        ['truncated PDF', pdfForm(Buffer.from('%PDF-1.4')), 400],
        ['wrong extension', pdfForm(undefined, 'page.html'), 400],
        ['long filename', pdfForm(undefined, `${'x'.repeat(252)}.pdf`), 400],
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
          {
            buffer: Buffer.from(pdf('committed')),
            originalname: 'committed.pdf',
          },
        ),
        /Fixture connection loss/,
      )
      const saved = await db.templateDocumentVersion.findFirstOrThrow({
        where: { tenantId: org.id },
      })
      assert(await stored(org.id, saved.id))
    },
  )

  await t.test(
    'any member can view and download text and PDF templates',
    async () => {
      const org = await workspace(
        'read',
        { userId: owner.id, role: 'owner' },
        { userId: viewer.id, role: 'viewer' },
      )
      const pasted = await created(org.id, { ...text, name: 'Accord / été' })
      const uploaded = await created(org.id, pdfForm())
      // Names saved before uploads required a PDF extension may be unsafe.
      assert(uploaded.latestVersion)
      const originalFilename = 'page<1>.html'
      await db.templateDocumentVersion.update({
        where: { id: uploaded.latestVersion.id },
        data: { originalFilename },
      })
      uploaded.latestVersion.originalFilename = originalFilename
      for (const [template, contentText, type, filename, content] of [
        [
          pasted,
          'Reference agreement',
          'text/plain; charset=utf-8',
          "filename*=UTF-8''Accord%20-%20%C3%A9t%C3%A9.txt",
          'Reference agreement',
        ],
        [
          uploaded,
          null,
          'application/pdf',
          'filename=page-1-.html.pdf',
          pdf('fixture'),
        ],
      ] as const) {
        const view = await send('GET', org.id, `/${template.id}`, viewer.cookie)
        assert.equal(view.status, 200)
        // Exact equality also proves that no storage key is returned.
        assert.deepEqual(await view.json(), { template, contentText })

        const download = await send(
          'GET',
          org.id,
          `/${template.id}/download`,
          viewer.cookie,
        )
        assert.equal(download.status, 200)
        assert.equal(download.headers.get('Content-Type'), type)
        assert.equal(
          download.headers.get('Content-Length'),
          String(Buffer.byteLength(content)),
        )
        assert.equal(download.headers.get('Cache-Control'), 'no-store')
        const disposition = download.headers.get('Content-Disposition') ?? ''
        assert.match(disposition, /^attachment;/)
        assert(disposition.includes(filename), disposition)
        assert.equal(await download.text(), content)
      }
    },
  )

  await t.test(
    'a cancelled download closes the storage stream without reporting an error',
    async (c) => {
      const org = await workspace('cancel', { userId: owner.id, role: 'owner' })
      const target = await created(org.id, pdfForm())
      const body = new Readable({
        read() {
          this.push(Buffer.alloc(64 * 1024))
        },
      })
      c.mock.method(uploads, 'getObject', async () => ({
        body,
        contentType: undefined,
        contentLength: undefined,
      }))
      const closed = new Promise((resolve) => body.once('close', resolve))
      const log = c.mock.method(process.stderr, 'write', () => true)
      const controller = new AbortController()
      const response = await fetch(
        `${base}/organizations/${org.id}/templates/${target.id}/download`,
        { headers: { Cookie: owner.cookie }, signal: controller.signal },
      )
      assert.equal(response.status, 200)
      controller.abort()
      await closed
      await delay(50)
      assert.equal(log.mock.callCount(), 0)
    },
  )

  await t.test(
    'content changes add versions and keep earlier text and files',
    async () => {
      const org = await workspace(
        'versions',
        { userId: owner.id, role: 'owner' },
        { userId: editor.id, role: 'editor' },
      )
      let current = await created(org.id, text)
      async function change(body: FormData | object) {
        const response = await send(
          'PATCH',
          org.id,
          `/${current.id}`,
          editor.cookie,
          body,
        )
        assert.equal(response.status, 200)
        const next = templateResponseSchema.parse(
          await response.json(),
        ).template
        assert.equal(next.version, current.version + 1)
        assert(next.updatedAt > current.updatedAt)
        current = next
        return next.latestVersion
      }
      assert.equal(current.version, 1)
      const first = current.latestVersion
      // Metadata and unchanged text keep the current version.
      assert.deepEqual(
        await change({
          version: current.version,
          name: 'Renamed',
          description: null,
          contentText: text.contentText,
        }),
        first,
      )
      assert.equal(current.name, 'Renamed')
      assert.equal(current.description, null)

      await change({
        version: current.version,
        contentText: 'Second text',
      })
      const third = await change(pdfChange(current.version, pdf('third')))
      const fourth = await change(pdfChange(current.version, pdf('fourth')))
      assert(third && fourth)
      assert.equal(current.version, 5)
      assert.equal(fourth.versionNumber, 4)
      assert.equal(current.name, 'Renamed')
      const versions = await db.templateDocumentVersion.findMany({
        where: { templateId: current.id },
        orderBy: { versionNumber: 'asc' },
      })
      assert.deepEqual(
        versions.map((item) => [
          item.versionNumber,
          item.sourceType,
          item.contentText,
          item.storageKey,
          item.createdById,
        ]),
        [
          [1, 'text', 'Reference agreement', null, owner.id],
          [2, 'text', 'Second text', null, editor.id],
          [3, 'pdf', null, storageKey(org.id, third.id), editor.id],
          [4, 'pdf', null, storageKey(org.id, fourth.id), editor.id],
        ],
      )
      assert.equal(
        (await stored(org.id, third.id))?.body.toString(),
        pdf('third'),
      )
      const download = (query: string) =>
        send('GET', org.id, `/${current.id}/download${query}`, owner.cookie)
      assert.equal(await (await download('')).text(), pdf('fourth'))
      // A requested version is served even after newer ones replace it.
      for (const [index, content] of [
        text.contentText,
        'Second text',
        pdf('third'),
        pdf('fourth'),
      ].entries()) {
        const response = await download(`?versionId=${versions[index].id}`)
        assert.equal(response.status, 200)
        assert.equal(await response.text(), content)
      }
      // A version must belong to the template in the path.
      const other = await created(org.id, text)
      assert(other.latestVersion)
      for (const [query, status] of [
        [`?versionId=${other.latestVersion.id}`, 404],
        [`?versionId=${randomUUID()}`, 404],
        ['?versionId=latest', 400],
        ['?version=1', 400],
      ] as const)
        assert.equal((await download(query)).status, status, query)
    },
  )

  await t.test(
    'conflicting updates save one change and discard the other upload',
    async (c) => {
      const org = await workspace(
        'conflict',
        { userId: owner.id, role: 'owner' },
        { userId: editor.id, role: 'editor' },
      )
      const original = await created(org.id, pdfForm())
      const put = c.mock.method(uploads, 'putObject')
      const responses = await Promise.all(
        [owner, editor].map((actor) =>
          send(
            'PATCH',
            org.id,
            `/${original.id}`,
            actor.cookie,
            pdfChange(original.version, pdf('race')),
          ),
        ),
      )
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409])
      const stale = await send(
        'PATCH',
        org.id,
        `/${original.id}`,
        owner.cookie,
        {
          version: original.version,
          name: 'Stale',
        },
      )
      assert.equal(stale.status, 409)
      assert.equal((await stale.json()).code, 'template_version_conflict')
      const path = `/${original.id}`
      for (const [method, body] of [
        [
          'PATCH',
          { version: original.version, contentText: 'Stale replacement' },
        ],
        ['DELETE', { version: original.version }],
      ] as const) {
        const response = await send(method, org.id, path, owner.cookie, body)
        assert.equal(response.status, 409)
        assert.equal((await response.json()).code, 'template_version_conflict')
      }
      const detail = await send('GET', org.id, path, owner.cookie)
      assert.equal(
        templateDetailResponseSchema.parse(await detail.json()).template
          .version,
        2,
      )

      const versions = await db.templateDocumentVersion.findMany({
        where: { templateId: original.id },
        orderBy: { versionNumber: 'asc' },
      })
      assert.deepEqual(
        versions.map(({ versionNumber }) => versionNumber),
        [1, 2],
      )
      for (const { id } of versions) assert(await stored(org.id, id))
      const attempts = put.mock.calls.map(({ arguments: [, id] }) => id)
      assert.equal(attempts.length, 2)
      const discarded = attempts.filter((id) => id !== versions[1].id)
      assert.equal(discarded.length, 1)
      assert.equal(await stored(org.id, discarded[0]), undefined)
      assert.deepEqual(await names(org.id, owner.cookie), ['Reference PDF'])
    },
  )

  await t.test(
    'template operations enforce roles, organization scope and input',
    async () => {
      const org = await workspace(
        'scope',
        { userId: owner.id, role: 'owner' },
        { userId: editor.id, role: 'editor' },
        { userId: viewer.id, role: 'viewer' },
      )
      const other = await workspace('other-scope', {
        userId: outsider.id,
        role: 'owner',
      })
      const target = await created(org.id, text)
      const path = `/${target.id}`
      const change = { version: target.version, name: 'Changed' }
      const operations = [
        ['GET', path, undefined],
        ['GET', `${path}/download`, undefined],
        ['PATCH', path, change],
        ['DELETE', path, { version: target.version }],
      ] as const
      for (const [method, url, body] of operations) {
        for (const [tenantId, cookie, status] of [
          [org.id, undefined, 401],
          [org.id, outsider.cookie, 404],
          // The template ID is real but belongs to another organization.
          [other.id, outsider.cookie, 404],
        ] as const) {
          const response = await send(method, tenantId, url, cookie, body)
          assert.equal(response.status, status, `${method} ${url}`)
        }
      }
      for (const [method, actor] of [
        ['PATCH', viewer],
        ['DELETE', viewer],
        ['DELETE', editor],
      ] as const) {
        const response = await send(method, org.id, path, actor.cookie, change)
        assert.equal(response.status, 403)
      }

      const invalid = new FormData()
      invalid.set('version', '1e0')
      invalid.set('name', 'Invalid version')
      assert.equal(
        (await send('PATCH', org.id, path, owner.cookie, invalid)).status,
        400,
      )
      const both = pdfChange(target.version, pdf('both'))
      both.set('contentText', 'Text')
      for (const body of [
        { name: 'No token' },
        { name: 'Legacy', expectedUpdatedAt: target.updatedAt },
        { version: target.version },
        { ...change, name: ' ' },
        { ...change, deletedAt: null },
        both,
        pdfChange(target.version, 'not a PDF'),
        pdfChange(target.version, malformedPdf),
      ]) {
        const response = await send('PATCH', org.id, path, owner.cookie, body)
        assert.equal(response.status, 400)
      }
      assert.equal(
        (await send('GET', org.id, '/not-a-uuid', owner.cookie)).status,
        400,
      )
      assert.equal(
        (await send('DELETE', org.id, path, owner.cookie)).status,
        400,
      )
      const view = await send('GET', org.id, path, owner.cookie)
      const detail = templateDetailResponseSchema.parse(await view.json())
      assert.deepEqual(detail.template, target)
    },
  )

  await t.test(
    'deletion hides a template and retains its versions and files',
    async () => {
      const org = await workspace('delete', { userId: owner.id, role: 'owner' })
      const target = await created(org.id, pdfForm())
      const path = `/${target.id}`
      assert(target.latestVersion)
      assert.equal(
        (
          await send('DELETE', org.id, path, owner.cookie, {
            version: target.version,
          })
        ).status,
        204,
      )
      for (const [method, url, body] of [
        ['GET', path, undefined],
        ['GET', `${path}/download`, undefined],
        ['PATCH', path, { version: target.version, name: 'Back' }],
        ['DELETE', path, { version: target.version }],
      ] as const) {
        const response = await send(method, org.id, url, owner.cookie, body)
        assert.equal(response.status, 404)
      }
      assert.deepEqual(await names(org.id, owner.cookie), [])
      const saved = await db.template.findUniqueOrThrow({
        where: { id: target.id },
        include: { documentVersions: true },
      })
      assert(saved.deletedAt)
      assert.equal(saved.version, target.version + 1)
      assert.equal(saved.documentVersions.length, 1)
      assert(await stored(org.id, target.latestVersion.id))
    },
  )
})
