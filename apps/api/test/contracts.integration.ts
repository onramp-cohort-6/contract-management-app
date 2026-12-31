import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { startHttpServer } from './http-server.js'
import { test } from 'node:test'
import {
  contractDocumentResponseSchema,
  contractListResponseSchema,
  contractResponseSchema,
  contractUploadResponseSchema,
  maxAgreementLength,
  tagListResponseSchema,
  type MembershipRole,
} from '@pactly/contracts'
import { createDatabase, type Prisma } from '@pactly/database'
import { createApp } from '../src/app.js'
import { hashPassword } from '../src/auth/credentials.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { accessCookie, createAuthRoutes } from '../src/auth/router.js'
import { createSessionService } from '../src/auth/session-service.js'
import { createContractRouter } from '../src/contracts/router.js'
import { createContractService } from '../src/contracts/service.js'
import { createContractUploads } from '../src/contracts/uploads.js'
import { createOrganizationRouter } from '../src/organizations/router.js'
import { createOrganizationService } from '../src/organizations/service.js'
import { storageKey } from '../src/storage/storage-service.js'
import { malformedPdf, pdf, textPdf } from './pdf-fixture.js'
import { waitForBlockedTransaction } from './lock-wait.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)
const origin = 'https://app.example.com'

test('contracts with PostgreSQL', async (t) => {
  const db = createDatabase(url)
  const prefix = `contracts-${randomUUID()}`
  const organizationIds: string[] = []
  const sessions = createSessionService(db, randomBytes(32))
  const organizations = createOrganizationService(db)
  const auth = createAuthRoutes(
    sessions,
    { origin, secure: true },
    createRegistrationService(db, async () => {}),
  )
  // Holds stored objects by key, like the bucket.
  const objects = new Map<string, Uint8Array>()
  const uploads = createContractUploads(db, {
    async putObject(tenantId, id, body) {
      const key = storageKey(tenantId, id)
      objects.set(key, body)
      return key
    },
    async getObject(tenantId, id) {
      const body = objects.get(storageKey(tenantId, id))
      return (
        body && {
          body: Readable.from([body]),
          contentType: 'application/pdf',
          contentLength: body.length,
        }
      )
    },
    async deleteObject(tenantId, id) {
      objects.delete(storageKey(tenantId, id))
    },
  })
  // A server per subtest keeps each one within the shared request limit.
  async function startServer() {
    const server = await startHttpServer(
      createApp(
        async () => true,
        auth,
        createOrganizationRouter(
          organizations,
          sessions,
          undefined,
          createContractRouter(
            organizations,
            createContractService(db),
            uploads,
          ),
        ),
      ),
    )
    base = server.base
    return server.close
  }
  let base = ''
  let stopServer: () => Promise<void> = async () => {}
  t.beforeEach(async () => {
    await stopServer()
    stopServer = await startServer()
  })
  t.after(async () => {
    await stopServer()
    try {
      const where = { tenantId: { in: organizationIds } }
      await db.$transaction([
        db.contractUpload.deleteMany({ where }),
        db.contractDocumentVersion.deleteMany({ where }),
        db.contractStatusHistory.deleteMany({ where }),
        db.contractTag.deleteMany({ where }),
        db.tag.deleteMany({ where }),
        db.contract.deleteMany({ where }),
        db.membership.deleteMany({ where }),
        db.organization.deleteMany({ where: { id: { in: organizationIds } } }),
        db.user.deleteMany({ where: { email: { startsWith: prefix } } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })

  const password = 'contracts integration password'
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

  async function createOrganization(
    name: string,
    members: Record<string, MembershipRole>,
  ) {
    const { id } = await db.organization.create({
      data: {
        name: `${prefix}-${name}`,
        memberships: {
          create: Object.entries(members).map(([userId, role]) => ({
            userId,
            role,
          })),
        },
      },
    })
    organizationIds.push(id)
    return id
  }
  const workspace = (name: string) =>
    createOrganization(name, {
      [owner.id]: 'owner',
      [editor.id]: 'editor',
      [viewer.id]: 'viewer',
    })

  type Actor = { cookie: string } | null
  function request(
    tenantId: string,
    path: string,
    actor: Actor,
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
  async function status(...args: Parameters<typeof request>) {
    const response = await request(...args)
    await response.arrayBuffer()
    return response.status
  }
  async function contractFrom(response: Response, expected: number) {
    const body: unknown = await response.json()
    assert.equal(response.status, expected, JSON.stringify(body))
    const { contract } = contractResponseSchema.parse(body)
    // The response holds nothing beyond the shared schema.
    assert.deepEqual(body, { contract })
    return contract
  }
  const minimal = { title: 'Agreement', counterparty: 'Acme' }
  async function create(tenantId: string, body: object = {}, actor = owner) {
    return contractFrom(
      await request(tenantId, '/contracts', actor, 'POST', {
        ...minimal,
        ...body,
      }),
      201,
    )
  }
  async function update(tenantId: string, id: string, body: object) {
    return contractFrom(
      await request(tenantId, `/contracts/${id}`, owner, 'PATCH', body),
      200,
    )
  }
  async function list(tenantId: string, query = '', actor = owner) {
    const response = await request(tenantId, `/contracts${query}`, actor)
    const body: unknown = await response.json()
    assert.equal(response.status, 200, JSON.stringify(body))
    const parsed = contractListResponseSchema.parse(body)
    assert.deepEqual(body, parsed)
    return parsed
  }
  const titles = async (...args: Parameters<typeof list>) =>
    (await list(...args)).contracts.map(({ title }) => title)
  async function tagNames(tenantId: string, actor = owner) {
    const response = await request(tenantId, '/tags', actor)
    assert.equal(response.status, 200)
    return tagListResponseSchema.parse(await response.json()).tags
  }

  await t.test(
    'document versions are tenant scoped, atomic, immutable and idempotent',
    async () => {
      const org = await workspace('documents')
      const foreign = await workspace('foreign-documents')
      const document = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Confidential', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      }
      const body = { ...minimal, document, requestId: randomUUID() }
      const created = await create(org, body, editor)
      const path = '/contracts/' + created.id
      const read = async () => {
        const response = await request(org, path + '/document', viewer)
        assert.equal(response.status, 200)
        return contractDocumentResponseSchema.parse(await response.json())
      }
      assert.deepEqual(await read(), {
        contractVersion: 1,
        document: { versionNumber: 1, content: document },
        file: null,
      })
      assert.equal(await status(foreign, path + '/document', owner), 404)
      assert.equal(await status(org, path + '/document', outsider), 404)
      assert.equal(
        await status(org, path, viewer, 'PATCH', { version: 1, document }),
        403,
      )
      assert.equal(await status(org, '/contracts', viewer, 'POST', body), 403)
      assert.equal(await status(org, '/contracts', editor, 'POST', body), 200)
      assert.equal(
        await status(org, '/contracts', editor, 'POST', {
          ...body,
          document: {
            ...document,
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Changed' }],
              },
            ],
          },
        }),
        409,
      )
      assert.equal(
        JSON.stringify(await list(org)).includes('Confidential'),
        false,
      )
      // A history conflict after the document insert must roll back the whole save.
      const conflict = await db.contractStatusHistory.create({
        data: {
          tenantId: org,
          contractId: created.id,
          contractVersion: 2,
          previousStatus: 'draft',
          newStatus: 'active',
          changedById: owner.id,
          changedAt: new Date(),
        },
      })
      try {
        assert.equal(
          await status(org, path, editor, 'PATCH', {
            version: 1,
            status: 'active',
            title: 'Should roll back',
            document: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'Uncommitted' }],
                },
              ],
            },
          }),
          500,
        )
      } finally {
        await db.contractStatusHistory.delete({ where: { id: conflict.id } })
      }
      assert.deepEqual(
        await contractFrom(await request(org, path, viewer), 200),
        created,
      )
      assert.deepEqual(await read(), {
        contractVersion: 1,
        document: { versionNumber: 1, content: document },
        file: null,
      })
      const metadata = await update(org, created.id, {
        version: 1,
        title: 'Renamed',
      })
      const unchanged = await update(org, created.id, {
        version: metadata.version,
        document,
      })
      assert.equal((await read()).document?.versionNumber, 1)
      const changed = (text: string) => ({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      })
      const writes = await Promise.all(
        ['First', 'Second'].map((text) =>
          status(org, path, editor, 'PATCH', {
            version: unchanged.version,
            document: changed(text),
            notes: text,
          }),
        ),
      )
      assert.deepEqual(writes.sort(), [200, 409])
      const current = await contractFrom(await request(org, path, viewer), 200)
      assert.deepEqual(current.history, created.history)
      assert.deepEqual(await read(), {
        contractVersion: current.version,
        document: { versionNumber: 2, content: changed(current.notes!) },
        file: null,
      })
      const versions = await db.contractDocumentVersion.findMany({
        where: { tenantId: org, contractId: created.id },
        orderBy: { versionNumber: 'asc' },
      })
      assert.deepEqual(
        versions.map((v) => v.contentText),
        ['Confidential', current.notes],
      )
      assert.deepEqual(versions[0].contentJson, document)
      assert.equal(
        await status(org, path, owner, 'DELETE', { version: current.version }),
        204,
      )
      assert.equal(await status(org, path + '/document', viewer), 404)
      const empty = await create(org)
      const response = await request(
        org,
        '/contracts/' + empty.id + '/document',
        viewer,
      )
      assert.deepEqual(await response.json(), {
        contractVersion: 1,
        document: null,
        file: null,
      })
      assert.equal(
        await status(org, '/contracts', owner, 'POST', {
          ...minimal,
          document: changed('\u0001'.repeat(60000)),
          paymentTerms: '\u0001'.repeat(5000),
          renewalTerms: '\u0001'.repeat(5000),
        }),
        413,
      )
      assert.equal(
        await status(org, '/contracts', owner, 'POST', {
          ...minimal,
          document,
          contentText: 'spoofed',
        }),
        400,
      )
    },
  )

  await t.test(
    'a contract can be created, read, edited and deleted',
    async () => {
      const org = await workspace('crud')
      const created = await create(
        org,
        {
          title: '  Master services  ',
          effectiveDate: '2027-01-01',
          expiryDate: '2099-12-31',
          value: '123456789012345.6789',
          currency: 'USD',
          paymentTerms: 'Net 30',
          notes: 'First line\nSecond line',
          tags: ['Services', 'services', 'Legal'],
        },
        editor,
      )
      assert.equal(created.title, 'Master services')
      assert.equal(created.status, 'draft')
      assert.equal(created.effectiveDate, '2027-01-01')
      assert.equal(created.expiryDate, '2099-12-31')
      assert.equal(created.value, '123456789012345.6789')
      assert.equal(created.notes, 'First line\nSecond line')
      assert.equal(created.renewalTerms, null)
      assert.equal(created.version, 1)
      assert.deepEqual(new Set(created.tags), new Set(['Services', 'Legal']))

      const path = `/contracts/${created.id}`
      assert.deepEqual(
        await contractFrom(await request(org, path, viewer), 200),
        created,
      )

      const edited = await update(org, created.id, {
        version: 1,
        counterparty: 'Globex',
        notes: null,
        value: null,
        tags: ['legal', 'Renewal'],
      })
      assert.equal(edited.version, 2)
      assert.equal(edited.counterparty, 'Globex')
      assert.equal(edited.title, 'Master services')
      assert.equal(edited.paymentTerms, 'Net 30')
      assert.equal(edited.effectiveDate, '2027-01-01')
      assert.equal(edited.notes, null)
      assert.equal(edited.value, null)
      assert.deepEqual(new Set(edited.tags), new Set(['Legal', 'Renewal']))
      assert.ok(edited.updatedAt > created.updatedAt)
      assert.equal(edited.createdAt, created.createdAt)
      const retagged = await update(org, created.id, { version: 2, tags: [] })
      assert.deepEqual(retagged.tags, [])
      assert.deepEqual(await tagNames(org), [])

      assert.equal(
        await status(org, path, owner, 'DELETE', { version: 3 }),
        204,
      )
      assert.equal(await status(org, path, owner), 404)
      assert.equal(
        await status(org, path, owner, 'PATCH', { version: 4, title: 'Back' }),
        404,
      )
      assert.equal(
        await status(org, path, owner, 'DELETE', { version: 3 }),
        404,
      )
      assert.equal((await list(org)).total, 0)
      // Deletion is soft, so the record and its history remain.
      const kept = await db.contract.findUniqueOrThrow({
        where: { id: created.id },
        include: { statusHistory: true },
      })
      assert.ok(kept.deletedAt)
      assert.equal(kept.statusHistory.length, 1)
    },
  )

  await t.test(
    'invalid input is rejected before anything is saved',
    async () => {
      const org = await workspace('validation')
      const { id } = await create(org, {
        effectiveDate: '2027-01-01',
        value: '10',
        currency: 'USD',
      })
      const path = `/contracts/${id}`
      for (const body of [
        { title: 'Missing counterparty' },
        { ...minimal, title: ' ' },
        { ...minimal, tenantId: randomUUID() },
        { ...minimal, value: '10' },
        { ...minimal, title: 'NUL\u0000' },
        { ...minimal, effectiveDate: '2027-02-01', expiryDate: '2027-01-01' },
      ])
        assert.equal(await status(org, '/contracts', owner, 'POST', body), 400)
      for (const body of [
        { title: 'No version' },
        { version: 1 },
        // Each of these is only invalid against the stored contract.
        { version: 1, expiryDate: '2026-12-31' },
        { version: 1, currency: null },
      ])
        assert.equal(await status(org, path, owner, 'PATCH', body), 400)
      assert.equal(await status(org, '/contracts/not-a-uuid', owner), 400)
      assert.equal(await status(org, path, owner, 'DELETE'), 400)
      assert.equal(
        await status(org, path, owner, 'DELETE', { version: 0 }),
        400,
      )
      assert.equal(
        await status(org, path, owner, 'DELETE', { version: 1 }, false),
        403,
      )
      assert.equal(await status(org, `/contracts/${randomUUID()}`, owner), 404)
      assert.equal(
        await status(org, '/contracts', owner, 'POST', minimal, false),
        403,
      )
      const { contracts, total } = await list(org)
      assert.equal(total, 1)
      assert.equal(contracts[0].version, 1)
    },
  )

  await t.test(
    'creation retries are bound to the actor, tenant and original payload',
    async () => {
      const org = await workspace('intent')
      const other = await workspace('other-intent')
      const body = { ...minimal, requestId: randomUUID(), tags: ['Legal'] }
      const send = () => request(org, '/contracts', editor, 'POST', body)
      const responses = await Promise.all([send(), send()])
      assert.deepEqual(responses.map((r) => r.status).sort(), [200, 201])
      const [first, second] = await Promise.all(
        responses.map((r) => contractFrom(r, r.status)),
      )
      assert.deepEqual(second, first)
      assert.equal((await list(org)).total, 1)
      const updated = await update(org, first.id, {
        version: 1,
        title: 'Changed',
      })
      assert.deepEqual(await contractFrom(await send(), 200), updated)
      const conflict = await request(org, '/contracts', editor, 'POST', {
        ...body,
        title: 'Changed',
      })
      assert.equal(conflict.status, 409)
      assert.equal((await conflict.json()).code, 'contract_creation_conflict')
      assert.equal(await status(org, '/contracts', viewer, 'POST', body), 403)
      assert.equal(await status(org, '/contracts', outsider, 'POST', body), 404)
      assert.notEqual((await create(org, body, owner)).id, first.id)
      assert.notEqual((await create(other, body, editor)).id, first.id)
      assert.equal(
        await status(org, `/contracts/${first.id}`, owner, 'DELETE', {
          version: updated.version,
        }),
        204,
      )
      const deleted = await send()
      assert.equal(deleted.status, 404)
      assert.equal((await deleted.json()).code, 'contract_creation_unavailable')
      assert.equal((await list(org)).total, 1)
      await db.membership.update({
        where: { tenantId_userId: { tenantId: org, userId: editor.id } },
        data: { role: 'viewer' },
      })
      assert.equal((await send()).status, 403)
    },
  )

  await t.test('every role is checked on every route', async () => {
    const org = await workspace('roles')
    const { id } = await create(org)
    const missing = `/contracts/${randomUUID()}`
    const cases: [string, string, object | undefined, number[]][] = [
      // Expected status for owner, editor, viewer, outsider and signed out.
      ['GET', '/contracts', undefined, [200, 200, 200, 404, 401]],
      ['GET', `/contracts/${id}`, undefined, [200, 200, 200, 404, 401]],
      ['GET', '/tags', undefined, [200, 200, 200, 404, 401]],
      ['POST', '/contracts', minimal, [201, 201, 403, 404, 401]],
      // A missing contract shows who passes the role check without a change.
      [
        'PATCH',
        missing,
        { version: 1, title: 'New' },
        [404, 404, 403, 404, 401],
      ],
      ['DELETE', missing, { version: 1 }, [404, 403, 403, 404, 401]],
    ]
    for (const [method, path, body, expected] of cases) {
      const actual = []
      for (const actor of [owner, editor, viewer, outsider, null])
        actual.push(await status(org, path, actor, method, body))
      assert.deepEqual(actual, expected, `${method} ${path}`)
    }
    const path = `/contracts/${id}`
    const change = { version: 1, title: 'New' }
    assert.equal(await status(org, path, viewer, 'PATCH', change), 403)
    assert.equal(await status(org, path, editor, 'DELETE', { version: 1 }), 403)
    assert.equal(await status(org, path, editor, 'PATCH', change), 200)
  })

  await t.test(
    'tenants cannot reach each other’s contracts or tags',
    async () => {
      const first = await createOrganization('tenant-a', {
        [owner.id]: 'owner',
      })
      // This owner belongs to both tenants, so only the route decides the scope.
      const second = await createOrganization('tenant-b', {
        [outsider.id]: 'owner',
        [owner.id]: 'owner',
      })
      const own = await create(first, {
        title: 'Own',
        tags: ['Shared', 'Mine'],
      })
      const foreign = await create(
        second,
        { title: 'Foreign', tags: ['shared', 'Secret'] },
        outsider,
      )
      const path = `/contracts/${foreign.id}`
      const change = { version: 1, title: 'Taken' }
      for (const [method, body] of [
        ['GET', undefined],
        ['PATCH', change],
        ['DELETE', { version: 1 }],
      ] as const) {
        // Through the caller's own tenant, and as a non-member of the other.
        assert.equal(await status(first, path, owner, method, body), 404)
        assert.equal(
          await status(first, `/contracts/${own.id}`, outsider, method, body),
          404,
        )
      }
      assert.deepEqual(await titles(first), ['Own'])
      assert.deepEqual(await titles(first, '?search=Foreign'), [])
      assert.deepEqual(await titles(first, '?tag=Secret'), [])
      assert.deepEqual(await titles(first, '?tag=shared'), ['Own'])
      assert.deepEqual(await titles(second, '?tag=shared'), ['Foreign'])
      assert.deepEqual(await tagNames(first), ['Mine', 'Shared'])
      assert.deepEqual(await tagNames(second), ['Secret', 'shared'])
      assert.deepEqual(
        await contractFrom(await request(second, path, outsider), 200),
        foreign,
      )

      await db.organization.update({
        where: { id: second },
        data: { deletedAt: new Date() },
      })
      assert.equal(await status(second, path, outsider), 404)
      assert.equal(await status(second, '/contracts', outsider), 404)
      assert.equal(
        await status(second, '/contracts', outsider, 'POST', minimal),
        404,
      )
    },
  )

  await t.test(
    'only one of two edits to the same version is saved',
    async () => {
      const org = await workspace('versions')
      const { id } = await create(org)
      const responses = await Promise.all(
        [owner, editor].map((actor, index) =>
          request(org, `/contracts/${id}`, actor, 'PATCH', {
            version: 1,
            title: `Edit ${index}`,
            tags: [`Tag ${index}`],
          }),
        ),
      )
      const winner = responses.findIndex((response) => response.status === 200)
      const saved = await contractFrom(responses[winner], 200)
      const loser = responses[1 - winner]
      assert.equal(loser.status, 409)
      assert.deepEqual(await loser.json(), {
        error: 'This contract was changed by someone else',
        code: 'contract_version_conflict',
      })
      assert.equal(saved.version, 2)
      assert.equal(saved.title, `Edit ${winner}`)
      assert.deepEqual(saved.tags, [`Tag ${winner}`])
      assert.deepEqual(
        await contractFrom(await request(org, `/contracts/${id}`, owner), 200),
        saved,
      )
    },
  )

  await t.test(
    'only tags linked to live contracts appear in filter options',
    async () => {
      const org = await workspace('deleted-tags')
      const archived = await create(org, { tags: ['Archived', 'Shared'] })
      await create(org, { tags: ['Shared'] })
      assert.deepEqual(await tagNames(org, viewer), ['Archived', 'Shared'])
      assert.equal(
        await status(org, `/contracts/${archived.id}`, owner, 'DELETE', {
          version: archived.version,
        }),
        204,
      )
      assert.equal(
        await db.contractTag.count({
          where: { tenantId: org, contractId: archived.id },
        }),
        2,
      )
      assert.deepEqual(await tagNames(org, viewer), ['Shared'])
    },
  )

  async function sendPdf(actor: Actor, document?: string, tenantId = '') {
    const form = new FormData()
    if (document !== undefined)
      form.set(
        'file',
        new Blob([document], { type: 'application/pdf' }),
        'agreement.pdf',
      )
    return fetch(`${base}/organizations/${tenantId}/contracts/pdf-uploads`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Pactly-CSRF': '1',
        ...(actor && { Cookie: actor.cookie }),
      },
      body: form,
    })
  }
  async function upload(tenantId: string, document: string, actor = owner) {
    const response = await sendPdf(actor, document, tenantId)
    assert.equal(response.status, 201)
    return contractUploadResponseSchema.parse(await response.json())
  }
  const agreement = (text: string) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  })
  await t.test('writers can upload a PDF and get its text', async () => {
    const org = await workspace('pdf-upload')
    const document = textPdf(['Services agreement\nClient: Acme', '', 'Terms'])
    for (const actor of [owner, editor]) {
      const { uploadId, pages } = await upload(org, document, actor)
      assert.deepEqual(pages, [
        { pageNumber: 1, text: 'Services agreement\nClient: Acme' },
        { pageNumber: 2, text: '' },
        { pageNumber: 3, text: 'Terms' },
      ])
      assert.ok(objects.has(`organizations/${org}/${uploadId}`))
    }
    const stored = objects.size
    async function refused(actor: Actor, content?: string) {
      const response = await sendPdf(actor, content, org)
      return [response.status, await response.text()] as const
    }
    assert.equal((await refused(viewer, document))[0], 403)
    assert.equal((await refused(outsider, document))[0], 404)
    assert.equal((await refused(null, document))[0], 401)
    assert.equal((await refused(owner))[0], 400)
    assert.equal((await refused(owner, malformedPdf))[0], 400)
    const [status, message] = await refused(owner, pdf('scan'))
    assert.equal(status, 422)
    assert.match(message, /No text was found/)
    const long = Array(90).fill('a'.repeat(100)).join('\n')
    assert.equal((await refused(owner, textPdf(Array(15).fill(long))))[0], 422)
    // Refused files are not stored, and an upload alone creates no contract.
    assert.equal(objects.size, stored)
    assert.equal((await list(org)).total, 0)
  })
  await t.test(
    'compressed pages pass QPDF and PDF.js within the text limit',
    async () => {
      const org = await workspace('compressed-pdf')
      const document = textPdf(['Terms' + ' '.repeat(4 * 1024 * 1024)], true)
      assert.ok(document.length < 16 * 1024)
      const { pages } = await upload(org, document)
      assert.deepEqual(pages, [{ pageNumber: 1, text: 'Terms' }])
      const lines = Array(40).fill('a'.repeat(80)).join('\n')
      const oversized = textPdf(Array<string>(20).fill(lines), true)
      assert.equal((await sendPdf(owner, oversized, org)).status, 422)
      assert.equal(
        await db.contractUpload.count({ where: { tenantId: org } }),
        1,
      )
    },
  )
  await t.test('a contract keeps its original PDF for members', async () => {
    const org = await workspace('pdf-contract')
    const foreign = await workspace('pdf-foreign')
    const source = textPdf(['Original terms'])
    const { uploadId } = await upload(org, source)
    const body = {
      ...minimal,
      requestId: randomUUID(),
      document: agreement('Reviewed terms'),
      documentUploadId: uploadId,
    }
    // Only the member who uploaded the PDF can use it, in the same workspace.
    assert.equal(await status(org, '/contracts', editor, 'POST', body), 409)
    assert.equal(await status(foreign, '/contracts', owner, 'POST', body), 409)
    assert.equal(
      await status(org, '/contracts', owner, 'POST', {
        ...body,
        document: undefined,
      }),
      400,
    )
    const send = () => request(org, '/contracts', owner, 'POST', body)
    const contract = await contractFrom(await send(), 201)
    // A repeated request finds the contract although the upload is used up.
    assert.equal((await contractFrom(await send(), 200)).id, contract.id)
    assert.equal(
      await status(org, '/contracts', owner, 'POST', {
        ...body,
        requestId: randomUUID(),
      }),
      409,
    )
    assert.equal((await list(org)).total, 1)

    const path = `/contracts/${contract.id}/document`
    async function read() {
      const response = await request(org, path, viewer)
      return contractDocumentResponseSchema.parse(await response.json())
    }
    const file = { versionNumber: 1, filename: 'agreement.pdf' }
    assert.deepEqual(await read(), {
      contractVersion: 1,
      document: { versionNumber: 1, content: body.document },
      file,
    })
    // Editing the text later keeps the original PDF.
    await update(org, contract.id, {
      version: 1,
      document: agreement('Edited terms'),
    })
    assert.deepEqual(await read(), {
      contractVersion: 2,
      document: { versionNumber: 2, content: agreement('Edited terms') },
      file,
    })
    const download = await request(org, path + '/pdf', viewer)
    assert.equal(download.status, 200)
    assert.equal(download.headers.get('content-type'), 'application/pdf')
    assert.match(
      download.headers.get('content-disposition') ?? '',
      /^attachment; filename=agreement\.pdf/,
    )
    assert.equal(await download.text(), source)
    assert.equal(await status(foreign, path + '/pdf', owner), 404)
    assert.equal(await status(org, path + '/pdf', outsider), 404)

    // A new PDF replaces it, even when the text stays the same.
    const next = textPdf(['Edited terms'])
    const replacement = await upload(org, next, editor)
    const changed = await request(
      org,
      `/contracts/${contract.id}`,
      editor,
      'PATCH',
      {
        version: 2,
        document: agreement('Edited terms'),
        documentUploadId: replacement.uploadId,
      },
    )
    assert.equal(changed.status, 200)
    await changed.arrayBuffer()
    assert.equal((await read()).file?.versionNumber, 3)
    assert.equal(await (await request(org, path + '/pdf', viewer)).text(), next)
    // Someone who still has the earlier version open gets the PDF they see.
    const viewed = await request(org, path + '/pdf?versionNumber=1', viewer)
    assert.equal(await viewed.text(), source)
    const latest = await request(org, path + '/pdf?versionNumber=3', viewer)
    assert.equal(await latest.text(), next)
    // Version 2 holds edited text only.
    for (const [version, expected] of [
      ['2', 404],
      ['9', 404],
      ['0', 400],
      ['x', 400],
    ] as const)
      assert.equal(
        await status(org, `${path}/pdf?versionNumber=${version}`, viewer),
        expected,
      )
    const plain = await create(org)
    assert.equal(
      await status(org, `/contracts/${plain.id}/document/pdf`, owner),
      404,
    )
  })
  await t.test('every accepted PDF can be saved as an agreement', async () => {
    const org = await workspace('pdf-size')
    // Arabic needs two bytes per character, so this is over 100 KB.
    const saved = await create(org, {
      document: agreement('\u0639'.repeat(maxAgreementLength)),
      notes: '\u0639'.repeat(10_000),
    })
    assert.equal(saved.version, 1)
    // Line breaks between pages count toward the limit of the agreement.
    const lines = (count: number) =>
      Array(count).fill('a'.repeat(80)).join('\n')
    const pages = [
      ...Array<string>(18).fill(lines(40)),
      lines(20) + '\n' + 'a'.repeat(78),
    ]
    assert.equal(pages.join('').length, maxAgreementLength)
    const response = await sendPdf(owner, textPdf(pages), org)
    assert.equal(response.status, 422)
    assert.match(await response.text(), /60,000 characters/)
    assert.equal(await db.contractUpload.count({ where: { tenantId: org } }), 0)
  })
  await t.test('unused PDFs are removed after a day', async () => {
    const org = await workspace('pdf-cleanup')
    const used = await upload(org, textPdf(['Used']))
    const contract = await create(org, {
      document: agreement('Used'),
      documentUploadId: used.uploadId,
    })
    const unused = await upload(org, textPdf(['Unused']))
    const key = storageKey(org, unused.uploadId)
    await uploads.removeExpired()
    assert.ok(objects.has(key))
    await db.$executeRaw`
      UPDATE contract_uploads SET created_at = statement_timestamp() - interval '24 hours'
      WHERE id = ${unused.uploadId}::uuid
    `
    const rejected = await request(
      org,
      `/contracts/${contract.id}`,
      owner,
      'PATCH',
      {
        version: 1,
        document: agreement('Expired'),
        documentUploadId: unused.uploadId,
      },
    )
    assert.equal(rejected.status, 409)
    assert.equal((await rejected.json()).code, 'contract_upload_unavailable')
    assert.ok(objects.has(key))
    await uploads.removeExpired()
    assert.equal(objects.has(key), false)
    assert.equal(await db.contractUpload.count({ where: { tenantId: org } }), 0)
    assert.equal(
      await status(org, `/contracts/${contract.id}/document/pdf`, owner),
      200,
    )
    assert.equal(
      await status(org, `/contracts/${contract.id}`, owner, 'PATCH', {
        version: 1,
        document: agreement('Late'),
        documentUploadId: unused.uploadId,
      }),
      409,
    )
    // The refused save changed nothing.
    assert.equal((await list(org)).contracts[0].version, 1)
  })
  await t.test('concurrent contracts share new tags', async () => {
    const org = await workspace('shared-tags')
    const names = ['Alpha', 'Beta', 'Gamma', 'Delta']
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        create(org, {
          tags: index % 2 ? names : names.map((n) => n.toUpperCase()).reverse(),
        }),
      ),
    )
    for (const { tags } of created) assert.equal(tags.length, names.length)
    assert.equal(await db.tag.count({ where: { tenantId: org } }), names.length)
  })

  // Runs the change in a transaction that stays open until the request waits on it.
  async function whileBlocked(
    change: (tx: Prisma.TransactionClient) => Promise<unknown>,
    send: () => Promise<Response>,
    afterWait?: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) {
    let pending: Promise<Response> | undefined
    await db.$transaction(async (tx) => {
      const [{ pid }] = await tx.$queryRaw<
        { pid: number }[]
      >`SELECT pg_backend_pid() AS pid`
      await change(tx)
      pending = send()
      await waitForBlockedTransaction(db, pid)
      await afterWait?.(tx)
    })
    assert(pending)
    return pending
  }

  await t.test(
    'detail and history share a snapshot across a concurrent status change',
    async () => {
      const org = await workspace('detail-snapshot')
      const original = await create(org)
      const path = `/contracts/${original.id}`
      const read = () => request(org, path, viewer)
      const pending = await whileBlocked(async (tx) => {
        // Pause the relation read after Prisma has selected the contract row.
        await tx.$executeRaw`LOCK TABLE contract_status_history IN ACCESS EXCLUSIVE MODE`
        await tx.contract.update({
          where: { id: original.id },
          data: { status: 'active', version: 2 },
        })
        await tx.contractStatusHistory.create({
          data: {
            tenantId: org,
            contractId: original.id,
            contractVersion: 2,
            previousStatus: 'draft',
            newStatus: 'active',
            changedById: owner.id,
          },
        })
      }, read)
      assert.deepEqual(await contractFrom(pending, 200), original)
      const latest = await contractFrom(await read(), 200)
      assert.equal(latest.version, 2)
      assert.equal(latest.status, 'active')
      assert.deepEqual(
        latest.history.map((event) => event.newStatus),
        ['draft', 'active'],
      )
    },
  )

  await t.test(
    'creation replay waits for the contract lock before reading history or deletion state',
    async () => {
      const org = await workspace('replay-lock')
      const body = { ...minimal, requestId: randomUUID() }
      const original = await create(org, body)
      const replay = () => request(org, '/contracts', owner, 'POST', body)
      const lock = (tx: Prisma.TransactionClient) =>
        tx.$queryRaw`SELECT id FROM contracts WHERE id = ${original.id}::uuid FOR UPDATE`
      // Start the replay before writing. An uncommitted update could otherwise
      // block the initial insert and mask a missing lock on the replay itself.
      const updated = await whileBlocked(lock, replay, async (tx) => {
        await tx.contract.update({
          where: { id: original.id },
          data: { status: 'active', version: 2 },
        })
        await tx.contractStatusHistory.create({
          data: {
            tenantId: org,
            contractId: original.id,
            contractVersion: 2,
            previousStatus: 'draft',
            newStatus: 'active',
            changedById: owner.id,
          },
        })
      })
      const result = await contractFrom(updated, 200)
      assert.equal(result.version, 2)
      assert.equal(result.status, 'active')
      assert.deepEqual(
        result.history.map((event) => event.newStatus),
        ['draft', 'active'],
      )
      const deleted = await whileBlocked(lock, replay, async (tx) => {
        await tx.contract.update({
          where: { id: original.id },
          data: { deletedAt: new Date(), version: 3 },
        })
      })
      assert.equal(deleted.status, 404)
      assert.equal((await deleted.json()).code, 'contract_creation_unavailable')
    },
  )

  await t.test('a role lost during a write stops that write', async () => {
    const org = await workspace('downgrade')
    const { id } = await create(org)
    const downgrade = (userId: string, role: MembershipRole) =>
      async function change(tx: Prisma.TransactionClient) {
        await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${org}::uuid FOR UPDATE`
        await tx.membership.update({
          where: { tenantId_userId: { tenantId: org, userId } },
          data: { role },
        })
      }
    const path = `/contracts/${id}`
    const edit = await whileBlocked(downgrade(editor.id, 'viewer'), () =>
      request(org, path, editor, 'PATCH', { version: 1, title: 'Too late' }),
    )
    assert.equal(edit.status, 403)
    const removal = await whileBlocked(downgrade(owner.id, 'editor'), () =>
      request(org, path, owner, 'DELETE', { version: 1 }),
    )
    assert.equal(removal.status, 403)
    const { contracts } = await list(org)
    assert.equal(contracts[0].title, 'Agreement')
    assert.equal(contracts[0].version, 1)
  })

  await t.test(
    'a stale delete cannot hide a newer edit, including after waiting for its lock',
    async () => {
      const org = await workspace('stale-delete')
      const { id } = await create(org)
      const path = `/contracts/${id}`
      const remove = () => request(org, path, owner, 'DELETE', { version: 1 })
      const blocked = await whileBlocked(
        (tx) =>
          tx.contract.update({
            where: { id },
            data: { title: 'New revision', version: 2 },
          }),
        remove,
      )
      assert.equal(blocked.status, 409)
      assert.equal((await blocked.json()).code, 'contract_version_conflict')
      assert.equal((await remove()).status, 409)
      assert.equal((await list(org)).contracts[0].title, 'New revision')
      assert.equal(
        await status(org, path, owner, 'DELETE', { version: 2 }),
        204,
      )
    },
  )

  await t.test(
    'an edit waiting on a deletion finds nothing to change',
    async () => {
      const org = await workspace('delete-race')
      const { id } = await create(org)
      const edit = await whileBlocked(
        (tx) =>
          tx.contract.update({
            where: { id },
            data: { deletedAt: new Date() },
          }),
        () =>
          request(org, `/contracts/${id}`, owner, 'PATCH', {
            version: 1,
            title: 'Too late',
          }),
      )
      assert.equal(edit.status, 404)
    },
  )

  await t.test('status changes are recorded with who made them', async () => {
    const org = await workspace('history')
    const changes = (contract: Awaited<ReturnType<typeof create>>) =>
      contract.history.map(({ previousStatus, newStatus, changedBy }) => [
        previousStatus,
        newStatus,
        changedBy?.id ?? null,
      ])
    const created = await create(org, {}, editor)
    assert.deepEqual(changes(created), [[null, 'draft', editor.id]])

    const active = await update(org, created.id, {
      version: 1,
      status: 'active',
    })
    const renamed = await update(org, created.id, {
      version: 2,
      title: 'Renamed',
      status: 'active',
    })
    assert.deepEqual(changes(renamed), changes(active))
    assert.equal(active.history[1].changedBy?.name, 'owner')

    // Saving a past expiry date without a status still expires the contract.
    const expired = await update(org, created.id, {
      version: 3,
      expiryDate: '2020-01-01',
    })
    assert.equal(expired.status, 'expired')
    const reactivated = await update(org, created.id, {
      version: 4,
      status: 'active',
    })
    assert.equal(reactivated.status, 'expired')
    assert.deepEqual(changes(reactivated), [
      [null, 'draft', editor.id],
      ['draft', 'active', owner.id],
      ['active', 'expired', null],
    ])

    // Simulate overlapping transactions whose start times disagree with write order.
    const events = await db.contractStatusHistory.findMany({
      where: { tenantId: org, contractId: created.id },
      orderBy: { contractVersion: 'asc' },
    })
    assert.deepEqual(
      events.map((event) => event.contractVersion),
      [1, 2, 4],
    )
    await db.contractStatusHistory.update({
      where: { id: events[2].id },
      data: { changedAt: new Date('2000-01-01T00:00:00Z') },
    })
    const reread = await contractFrom(
      await request(org, `/contracts/${created.id}`, viewer),
      200,
    )
    assert.deepEqual(changes(reread), changes(reactivated))

    const pastDue = await create(org, {
      status: 'active',
      expiryDate: '2020-01-01',
    })
    assert.equal(pastDue.status, 'expired')
    assert.deepEqual(changes(pastDue), [[null, 'expired', null]])
  })

  await t.test('lists can be filtered, sorted and paged', async () => {
    const org = await workspace('queries')
    for (const body of [
      { title: 'Bravo 100% cover', expiryDate: '2098-01-31', tags: ['Legal'] },
      { title: 'alpha_one', counterparty: 'Initech', status: 'active' },
      { title: 'Delta \\ path', expiryDate: '2097-06-30', tags: ['HR'] },
      {
        title: 'Charlie 1000',
        counterparty: 'initech Ltd',
        status: 'active',
        expiryDate: '2099-12-31',
        tags: ['Legal', 'HR'],
      },
    ])
      await create(org, body)
    const [alpha, bravo, charlie, delta] = [
      'alpha_one',
      'Bravo 100% cover',
      'Charlie 1000',
      'Delta \\ path',
    ]
    const expectations: [string, string[]][] = [
      ['', [charlie, delta, alpha, bravo]],
      ['?direction=asc', [bravo, alpha, delta, charlie]],
      ['?sort=title&direction=asc', [alpha, bravo, charlie, delta]],
      ['?sort=title', [delta, charlie, bravo, alpha]],
      // Contracts without an expiry date come last in both directions.
      ['?sort=expiryDate&direction=asc', [delta, bravo, charlie, alpha]],
      ['?sort=expiryDate', [charlie, bravo, delta, alpha]],
      ['?search=INITECH', [charlie, alpha]],
      ['?search=%25', [bravo]],
      ['?search=_', [alpha]],
      ['?search=%5C', [delta]],
      ['?status=active', [charlie, alpha]],
      ['?tag=legal', [charlie, bravo]],
      ['?tag=Legal&tag=HR', [charlie, delta, bravo]],
      ['?tag=Unknown', []],
      // Both ends of the range are included.
      ['?expiryFrom=2098-01-31&expiryTo=2099-12-31', [charlie, bravo]],
      ['?expiryTo=2098-01-30', [delta]],
      ['?status=active&expiryFrom=2099-01-01&tag=hr', [charlie]],
    ]
    for (const [query, expected] of expectations)
      assert.deepEqual(await titles(org, query), expected, query)

    const page = await list(org, '?pageSize=3&page=2')
    assert.deepEqual(
      page.contracts.map(({ title }) => title),
      [bravo],
    )
    assert.deepEqual([page.total, page.page, page.pageSize], [4, 2, 3])
    const beyond = await list(org, '?page=9')
    assert.deepEqual([beyond.contracts, beyond.total], [[], 4])
    assert.equal(beyond.pageSize, 8)
    for (const query of [
      '?pageSize=101',
      '?page=0',
      '?sort=notes',
      '?status=pending',
      '?expiryFrom=tomorrow',
      '?expiryFrom=2027-01-02&expiryTo=2027-01-01',
      '?search=' + 'a'.repeat(251),
      '?' + Array.from({ length: 21 }, (_, i) => `tag=tag-${i}`).join('&'),
      '?tenantId=1',
    ])
      assert.equal(await status(org, `/contracts${query}`, owner), 400, query)
    assert.deepEqual(await tagNames(org, viewer), ['HR', 'Legal'])
  })
})
