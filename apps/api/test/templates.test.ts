import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import express, { type ErrorRequestHandler } from 'express'
import {
  deleteTemplateRequestSchema,
  templateFilename,
  updateTemplateRequestSchema,
} from '@pactly/contracts'
import type { Database } from '@pactly/database'
import { HttpError } from '../src/http-error.js'
import { createTemplateService } from '../src/templates/service.js'
import {
  pdfParserEnvironment,
  qpdfDiagnostics,
  runPdfParser,
} from '../src/documents/pdf-process.js'
import { readPdfUpload } from '../src/documents/pdf-upload.js'
import { malformedPdf, pdf } from './pdf-fixture.js'

test('template writes require a positive numeric record version', () => {
  for (const version of [undefined, null, 0, -1, 1.5, '1', true]) {
    assert.equal(
      updateTemplateRequestSchema.safeParse({ name: 'NDA', version }).success,
      false,
    )
    assert.equal(
      deleteTemplateRequestSchema.safeParse({ version }).success,
      false,
    )
  }
  assert.equal(
    deleteTemplateRequestSchema.safeParse({ version: 1, name: 'NDA' }).success,
    false,
  )
  assert.equal(
    updateTemplateRequestSchema.safeParse({
      version: 1,
      name: 'NDA',
      expectedUpdatedAt: new Date().toISOString(),
    }).success,
    false,
  )
})

test('template filenames are safe and keep the document extension', () => {
  for (const [name, extension, expected] of [
    ['agreement.pdf', 'pdf', 'agreement.pdf'],
    ['Accord / été', 'txt', 'Accord - été.txt'],
    ['NDA.PDF', 'pdf', 'NDA.pdf'],
    ['page.html', 'pdf', 'page.html.pdf'],
    ['../../etc/passwd', 'pdf', '-..-etc-passwd.pdf'],
    ['a<b>:"c|?*\\d', 'txt', 'a-b---c----d.txt'],
    ['line\r\nbreak\u0000\u007f', 'txt', 'linebreak.txt'],
    // A right-to-left override would display this as "invoiceexe.pdf".
    ['invoice\u202efdp.exe', 'pdf', 'invoicefdp.exe.pdf'],
    ['CON', 'txt', '_CON.txt'],
    ['lpt1.notes', 'txt', '_lpt1.notes.txt'],
    ['Console', 'txt', 'Console.txt'],
    [' ... ', 'pdf', 'template.pdf'],
    ['.pdf', 'pdf', 'pdf.pdf'],
    ['😀'.repeat(250), 'pdf', `${'😀'.repeat(200)}.pdf`],
  ] as const)
    assert.equal(templateFilename(name, extension), expected)
})

async function uploadServer(t: TestContext) {
  const app = express()
  app.post('/', readPdfUpload, (_req, res) => res.sendStatus(204))
  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    void next
    res.sendStatus(error instanceof HttpError ? error.status : 500)
  }
  app.use(onError)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  return { server, url: `http://127.0.0.1:${address.port}/` }
}

test(
  'multipart deadlines and disconnects release both upload slots',
  { timeout: 5000 },
  async (t) => {
    const { server, url } = await uploadServer(t)
    t.mock.timers.enable({ apis: ['setTimeout'] })

    async function partialUpload() {
      const received = once(server, 'request')
      const client = request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/form-data; boundary=test' },
      })
      client.on('error', () => {}) // Expected when the server closes the socket.
      client.write(
        '--test\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n%PDF-',
      )
      const [incoming] = await received
      return { client, incoming }
    }
    const stalled = await partialUpload()
    const disconnected = await partialUpload()
    async function submit() {
      const body = new FormData()
      body.set('name', 'Template')
      return (await fetch(url, { method: 'POST', body })).status
    }
    assert.equal(await submit(), 503)
    const closed = new Promise<void>((resolve) =>
      stalled.client.once('close', resolve),
    )
    const aborted = once(disconnected.incoming, 'aborted')
    disconnected.client.destroy()
    await aborted
    const invalid = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data' },
      body: 'missing boundary',
    })
    assert.equal(invalid.status, 400)
    assert.equal(await submit(), 204)
    t.mock.timers.tick(59_000)
    const chunk = once(stalled.incoming, 'data')
    stalled.client.write('1.7')
    await chunk
    t.mock.timers.tick(1_000)
    await closed
    const first = await partialUpload()
    const second = await partialUpload()
    assert.equal(await submit(), 503)
    const cleanup = Promise.all([
      once(first.incoming, 'aborted'),
      once(second.incoming, 'aborted'),
    ])
    first.client.destroy()
    second.client.destroy()
    await cleanup
  },
)

test('only the Linux QPDF child receives the glibc arena setting', () => {
  const original = process.env.MALLOC_ARENA_MAX
  assert.equal(pdfParserEnvironment('pdf-check', 'linux').MALLOC_ARENA_MAX, '2')
  assert.equal(
    'MALLOC_ARENA_MAX' in pdfParserEnvironment('pdf-text-worker', 'linux'),
    false,
  )
  assert.equal(
    'MALLOC_ARENA_MAX' in pdfParserEnvironment('pdf-check', 'win32'),
    false,
  )
  assert.equal(process.env.MALLOC_ARENA_MAX, original)
})

test('QPDF diagnostics are bounded and expose only fixed categories', () => {
  for (const [message, category] of [
    ["can't find startxref", 'cross_reference'],
    ['unable to find /Root dictionary', 'catalog'],
    ['std::bad_alloc', 'allocation'],
    ['invalid password', 'password'],
    ['unexpected EOF', 'truncated_input'],
    ['unknown failure', 'unclassified'],
  ]) {
    const capture = qpdfDiagnostics()
    const raw = Buffer.from('private.pdf token=secret ' + message)
    capture.append(raw.subarray(0, 30))
    capture.append(raw.subarray(30))
    capture.append(Buffer.alloc(1024 * 1024, 65))
    capture.append(Buffer.from('out of memory'))
    assert.deepEqual(capture.summary(), { category, truncated: true })
  }
  assert.deepEqual(qpdfDiagnostics().summary(), {
    category: 'empty',
    truncated: false,
  })
})

test('a real QPDF rejection emits one sanitized event', async (t) => {
  const events: string[] = []
  const write = process.stderr.write.bind(process.stderr)
  t.mock.method(process.stderr, 'write', (chunk: string | Uint8Array) => {
    if (String(chunk).includes('pdf_parser_failed')) {
      events.push(String(chunk))
      return true
    }
    return write(chunk)
  })
  const bytes = Buffer.from(malformedPdf)
  await assert.rejects(runPdfParser('pdf-check', bytes, 10_000))
  assert.equal(events.length, 1)
  assert.deepEqual(JSON.parse(events[0]), {
    event: 'pdf_parser_failed',
    parser: 'pdf-check',
    reason: 'parser_exit',
    code: 2,
    signal: null,
    inputBytes: bytes.length,
    qpdf: { category: 'cross_reference', truncated: false },
  })
})

test('uploads must be complete PDFs with a matching name and type', async (t) => {
  const { url } = await uploadServer(t)
  const trailer = 'startxref\n0\n%%EOF'
  const valid = pdf('fixture')
  for (const [label, content, name, type, status] of [
    ['valid', valid, 'nda.pdf', 'application/pdf', 204],
    ['uppercase extension', valid, 'NDA.PDF', 'application/pdf', 204],
    ['unknown type', valid, 'nda.pdf', 'application/octet-stream', 204],
    ['CRLF', pdf('fixture', '\r\n'), 'a.pdf', 'application/pdf', 204],
    [
      'xref stream',
      pdf('fixture', '\n', true),
      'a.pdf',
      'application/pdf',
      204,
    ],
    ['missing structure', malformedPdf, 'a.pdf', 'application/pdf', 400],
    [
      'invalid offset',
      valid.replace(/startxref\n\d+/, 'startxref\n1'),
      'a.pdf',
      'application/pdf',
      400,
    ],
    [
      'missing catalog',
      valid.replace('/Root 1 0 R', '/Root 9 0 R'),
      'a.pdf',
      'application/pdf',
      400,
    ],
    ['wrong extension', valid, 'page.html', 'application/pdf', 400],
    ['wrong type', valid, 'nda.pdf', 'text/html', 400],
    ['no version', `%PDF-\n${trailer}`, 'nda.pdf', 'application/pdf', 400],
    ['late header', `<html>${valid}`, 'nda.pdf', 'application/pdf', 400],
    ['truncated', '%PDF-1.7\nbody', 'nda.pdf', 'application/pdf', 400],
    [
      'appended content',
      valid + 'x'.repeat(1024),
      'nda.pdf',
      'application/pdf',
      400,
    ],
  ] as const) {
    const form = new FormData()
    form.set('file', new Blob([content], { type }), name)
    const response: Response = await fetch(url, {
      method: 'POST',
      body: form,
    })
    assert.equal(response.status, status, label)
  }
})

test('without storage only PDF transfers are unavailable', async () => {
  const unavailable = { status: 503, message: 'PDF storage is not available' }
  const pdfVersion = {
    id: randomUUID(),
    sourceType: 'pdf',
    originalFilename: 'nda.pdf',
    contentText: null,
  }
  const textVersion = {
    ...pdfVersion,
    sourceType: 'text',
    contentText: 'Terms',
  }
  let version: object = pdfVersion
  // Any other database access would throw.
  const db = {
    template: {
      findFirst: async () => ({ name: 'NDA', documentVersions: [version] }),
    },
  } as unknown as Database
  const templates = createTemplateService(db, undefined)
  const ids = [randomUUID(), randomUUID()] as const

  await assert.rejects(
    templates.create(
      ...ids,
      { sourceType: 'pdf', name: 'NDA' },
      { buffer: Buffer.from(pdf('fixture')), originalname: 'nda.pdf' },
    ),
    unavailable,
  )
  await assert.rejects(templates.download(...ids, randomUUID()), unavailable)
  version = textVersion
  const file = await templates.download(...ids, randomUUID())
  assert.equal(file.filename, 'NDA.txt')
  assert.equal(Buffer.concat(await file.body.toArray()).toString(), 'Terms')
})

test('the API starts and serves requests without storage settings', async (t) => {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  assert(address && typeof address !== 'string')
  await new Promise((resolve) => probe.close(resolve))

  const api = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      fileURLToPath(new URL('../src/index.ts', import.meta.url)),
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        API_PORT: String(address.port),
        // Nothing connects to these services before a request needs them.
        DATABASE_URL: 'postgresql://user:password@127.0.0.1:1/pactly',
        REDIS_URL: 'redis://127.0.0.1:1',
        AUTH_JWT_SECRET: randomBytes(32).toString('hex'),
        AUTH_WEB_ORIGIN: 'http://localhost:4000',
        // Blank values also override a developer's local .env file.
        S3_ENDPOINT: '',
        S3_REGION: '',
        S3_BUCKET: '',
        S3_ACCESS_KEY_ID: '',
        S3_SECRET_ACCESS_KEY: 'private',
      },
      timeout: 30_000,
    },
  )
  const exited = once(api, 'exit')
  t.after(async () => {
    api.kill('SIGKILL')
    await exited
  })
  let output = ''
  let errors = ''
  api.stderr.on('data', (chunk) => (errors += String(chunk)))
  const listening = new Promise<void>((resolve) => {
    api.stdout.on('data', (chunk) => {
      output += String(chunk)
      if (output.includes('Pactly API on port')) resolve()
    })
  })
  await Promise.race([
    listening,
    exited.then(() => assert.fail(`The API exited: ${errors}`)),
  ])

  const base = `http://127.0.0.1:${address.port}`
  assert.equal((await fetch(`${base}/health`)).status, 200)
  const organizations = await fetch(`${base}/organizations`)
  assert.equal(organizations.status, 401)
  assert.match(errors, /PDF storage is not available.*S3_ENDPOINT/)
  assert.doesNotMatch(errors, /private/)
})
