import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { MembershipRole } from '@pactly/contracts'
import { createDatabase } from '@pactly/database'
import { Queue } from 'bullmq'
import { redisConnection } from '../src/config/redis.js'
import { readStorageEnv } from '../src/config/storage-env.js'
import { extractPdfText } from '../src/documents/pdf-text.js'
import { runPdfParser } from '../src/documents/pdf-process.js'
import { createStorage } from '../src/storage/storage-service.js'
import {
  createExtractionJobs,
  startExtractionWorker,
} from '../src/templates/extraction-queue.js'
import { createExtractionService } from '../src/templates/extraction-service.js'
import { createTemplateService } from '../src/templates/service.js'
import { pdf, textPdf } from './pdf-fixture.js'

const { TEST_DATABASE_URL: url, TEST_REDIS_URL: redisUrl } = process.env
assert(url, 'Set TEST_DATABASE_URL to a disposable, migrated database')
assert(redisUrl, 'Set TEST_REDIS_URL to a disposable Redis')
// The worker processes every unfinished PDF in the database, so this suite must
// not run at the same time as others that upload PDFs.
const connection = redisConnection(redisUrl)

test('template PDF text extraction', async (t) => {
  const db = createDatabase(url)
  const storage = createStorage(
    readStorageEnv({
      S3_ENDPOINT: process.env.TEST_S3_ENDPOINT,
      S3_REGION: 'us-east-1',
      S3_BUCKET: `pactly-test-${randomUUID()}`,
      S3_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY,
    }),
  )
  // Subtests replace getObject to simulate storage failures.
  const files = { ...storage }
  // A unique queue keeps the suite away from other jobs.
  const name = `extraction-test-${randomUUID()}`
  const settings = { name, backoffMs: 10 }
  const jobs = createExtractionJobs(connection, settings)
  const queue = new Queue(name, { connection })
  const templates = createTemplateService(db, storage, jobs)
  // Uploads made without a queue, as before this feature or while Redis is down.
  const unqueued = createTemplateService(db, storage)
  let failStart = false
  let starts = 0
  const service = createExtractionService(db, files, (data) =>
    extractPdfText(data, undefined, (...args) => {
      starts++
      if (failStart) {
        failStart = false
        throw Object.assign(new Error('spawn failed'), { code: 'EAGAIN' })
      }
      return runPdfParser(...args)
    }),
  )
  const start = () =>
    startExtractionWorker(connection, service, {
      ...settings,
      recoveryIntervalMs: 100,
    })
  let worker = start()

  const owner = await db.user.create({
    data: { email: `${name}@example.com`, name: 'Owner', passwordHash: 'x' },
  })
  const viewer = await db.user.create({
    data: { email: `v-${name}@example.com`, name: 'Viewer', passwordHash: 'x' },
  })
  async function workspace(...members: [string, MembershipRole][]) {
    const organization = await db.organization.create({
      data: {
        name,
        memberships: {
          create: members.map(([userId, role]) => ({ userId, role })),
        },
      },
    })
    return organization.id
  }
  const org = await workspace([owner.id, 'owner'], [viewer.id, 'viewer'])
  const otherOrg = await workspace([owner.id, 'owner'])

  t.after(async () => {
    await worker.close()
    await jobs.close()
    await queue.obliterate({ force: true })
    await queue.close()
    const where = { tenantId: { in: [org, otherOrg] } }
    await db.templateDocumentPage.deleteMany({ where })
    await db.templateDocumentVersion.deleteMany({ where })
    await db.template.deleteMany({ where })
    await db.membership.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: where.tenantId } })
    await db.user.deleteMany({ where: { id: { in: [owner.id, viewer.id] } } })
    storage.close()
    await db.$disconnect()
  })
  await storage.initializeBucket()

  async function upload(content: string, target = templates) {
    const { template } = await target.create(
      org,
      owner.id,
      { sourceType: 'pdf', name: 'Reference' },
      { buffer: Buffer.from(content), originalname: 'reference.pdf' },
    )
    assert(template.latestVersion)
    return { id: template.id, versionId: template.latestVersion.id }
  }
  async function settled(id: string, versionId?: string) {
    // Include parser startup and the extraction timeout on slower CI hosts.
    const deadline = Date.now() + 75_000
    while (Date.now() < deadline) {
      const text = await templates.text(org, viewer.id, id, versionId)
      if (['completed', 'failed'].includes(text.processingStatus)) return text
      await delay(50)
    }
    throw new Error('Extraction did not finish')
  }

  await t.test(
    'stores the text of every page for members to read',
    async () => {
      const { id, versionId } = await upload(
        textPdf(['First page', '', 'Third']),
      )
      assert.deepEqual(await settled(id), {
        versionId,
        versionNumber: 1,
        processingStatus: 'completed',
        error: null,
        pages: [
          { pageNumber: 1, text: 'First page' },
          { pageNumber: 2, text: '' },
          { pageNumber: 3, text: 'Third' },
        ],
      })
      // The editor treats contentText as pasted text that replaces the PDF.
      const detail = await templates.get(org, viewer.id, id)
      assert.equal(detail.contentText, null)
      assert.equal(detail.template.latestVersion?.processingStatus, 'completed')
    },
  )

  await t.test('keeps the text of each document version', async () => {
    const { id, versionId } = await upload(textPdf(['Old terms']))
    await settled(id)
    await templates.update(
      org,
      owner.id,
      id,
      { version: 1 },
      {
        buffer: Buffer.from(textPdf(['New terms'])),
        originalname: 'new.pdf',
      },
    )
    assert.equal((await settled(id)).pages[0]?.text, 'New terms')
    assert.equal((await settled(id, versionId)).pages[0]?.text, 'Old terms')
  })

  await t.test('does not retry a scan and explains the failure', async () => {
    const reads = t.mock.method(files, 'getObject')
    const { id, versionId } = await upload(pdf('scan'))
    const text = await settled(id)
    assert.equal(text.processingStatus, 'failed')
    assert.match(text.error ?? '', /may be a scan/)
    assert.deepEqual(text.pages, [])
    await delay(200)
    assert.equal(
      reads.mock.calls.filter((call) => call.arguments[1] === versionId).length,
      1,
    )
    reads.mock.restore()
  })

  await t.test('reports a stored file that is missing', async () => {
    const missing = t.mock.method(files, 'getObject', async () => undefined)
    const { id } = await upload(textPdf(['Lost']), unqueued)
    assert.match((await settled(id)).error ?? '', /could not be found/)
    missing.mock.restore()
  })

  await t.test(
    'retries a temporary parser startup failure without manual intervention',
    async () => {
      const before = starts
      failStart = true
      const { id } = await upload(textPdf(['Recovered after EAGAIN']))
      const result = await settled(id)
      assert.equal(result.processingStatus, 'completed')
      assert.equal(result.pages[0]?.text, 'Recovered after EAGAIN')
      assert.equal(starts - before, 2)
    },
  )

  await t.test('recovers from temporary storage failures', async () => {
    const getObject = storage.getObject
    let failures = 2
    const flaky = t.mock.method(
      files,
      'getObject',
      async (tenantId: string, objectId: string) => {
        if (failures-- > 0) throw new Error('storage secret')
        return getObject(tenantId, objectId)
      },
    )
    const { id } = await upload(textPdf(['Recovered']))
    assert.equal((await settled(id)).pages[0]?.text, 'Recovered')
    assert.equal(flaky.mock.callCount(), 3)
    flaky.mock.restore()
  })

  await t.test('stops after repeated failures and can be retried', async () => {
    const down = t.mock.method(files, 'getObject', async () => {
      throw new Error('storage secret')
    })
    const { id } = await upload(textPdf(['Eventually']))
    const failed = await settled(id)
    assert.equal(failed.processingStatus, 'failed')
    assert.match(failed.error ?? '', /temporary problem/)
    assert.equal(down.mock.callCount(), 5)
    down.mock.restore()

    await assert.rejects(templates.retryExtraction(org, viewer.id, id), {
      status: 403,
    })
    await templates.retryExtraction(org, owner.id, id)
    const retried = await settled(id)
    assert.equal(retried.processingStatus, 'completed')
    assert.equal(retried.pages[0]?.text, 'Eventually')
    await assert.rejects(templates.retryExtraction(org, owner.id, id), {
      status: 409,
    })
  })

  await t.test('picks up uploads that were never queued', async () => {
    const { id } = await upload(textPdf(['Uploaded earlier']), unqueued)
    assert.equal((await settled(id)).pages[0]?.text, 'Uploaded earlier')
  })

  await t.test('skips deleted templates and repeated jobs', async () => {
    await worker.close()
    const deleted = await upload(textPdf(['Deleted']))
    const repeated = await upload(textPdf(['Once']))
    await templates.remove(org, owner.id, deleted.id, 1)
    const target = { tenantId: org, versionId: repeated.versionId, attempt: 1 }
    await Promise.all([service.process(target), service.process(target)])
    await service.process(target)
    await service.process({ ...target, versionId: deleted.versionId })
    // A job that names another organization finds nothing.
    await service.process({ ...target, tenantId: otherOrg })
    // A late failure must not replace a completed result.
    await service.fail(target)
    assert.equal((await settled(repeated.id)).pages.length, 1)
    assert.equal(
      await db.templateDocumentPage.count({
        where: { templateVersionId: deleted.versionId },
      }),
      0,
    )
    worker = start()
  })

  await t.test('ignores an earlier attempt after a retry', async () => {
    await worker.close()
    const { id, versionId } = await upload(textPdf(['Second try']), unqueued)
    const first = { tenantId: org, versionId, attempt: 1 }
    const status = async () =>
      (await templates.text(org, viewer.id, id)).processingStatus

    // The first attempt is still reading the file when it is given up on.
    let resume = () => {}
    const paused = new Promise<void>((resolve) => (resume = resolve))
    const slow = createExtractionService(db, storage, async () => {
      await paused
      return ['From the first attempt']
    }).process(first)
    while ((await status()) !== 'processing') await delay(10)
    await service.fail(first)
    // Without a queue, the retry waits for the worker to find it.
    await unqueued.retryExtraction(org, owner.id, id)
    await service.fail(first)
    assert.equal(await status(), 'pending')
    resume()
    await slow
    await service.process(first)
    assert.equal(await status(), 'pending')

    worker = start()
    const text = await settled(id)
    assert.equal(text.processingStatus, 'completed')
    assert.deepEqual(text.pages, [{ pageNumber: 1, text: 'Second try' }])
    const { extractionAttempt } =
      await db.templateDocumentVersion.findUniqueOrThrow({
        where: { id: versionId },
      })
    assert.equal(extractionAttempt, 2)
  })

  await t.test('keeps text inside the organization', async () => {
    const { id } = await upload(textPdf(['Private']))
    await settled(id)
    await assert.rejects(templates.text(otherOrg, owner.id, id), {
      status: 404,
    })
    const { template } = await templates.create(org, owner.id, {
      sourceType: 'text',
      name: 'Pasted',
      contentText: 'Terms',
    })
    await assert.rejects(templates.text(org, owner.id, template.id), {
      status: 404,
    })
  })
})
