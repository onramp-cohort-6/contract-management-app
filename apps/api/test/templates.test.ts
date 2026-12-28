import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import express, { type ErrorRequestHandler } from 'express'
import { templateFilename } from '@pactly/contracts'
import type { Database } from '@pactly/database'
import { HttpError } from '../src/http-error.js'
import { createTemplateService } from '../src/templates/service.js'
import { readPdfUpload } from '../src/templates/upload.js'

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

test('uploads must be complete PDFs with a matching name and type', async (t) => {
  const app = express()
  app.post('/', readPdfUpload, (_req, res) => {
    res.sendStatus(204)
  })
  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    void next
    res.sendStatus(error instanceof HttpError ? error.status : 500)
  }
  app.use(handleError)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')

  const url = `http://127.0.0.1:${address.port}`
  const trailer = 'startxref\n0\n%%EOF'
  const valid = `%PDF-1.7\nbody\n${trailer}\n`
  for (const [label, content, name, type, status] of [
    ['valid', valid, 'nda.pdf', 'application/pdf', 204],
    ['uppercase extension', valid, 'NDA.PDF', 'application/pdf', 204],
    ['unknown type', valid, 'nda.pdf', 'application/octet-stream', 204],
    ['CRLF', valid.replaceAll('\n', '\r\n'), 'a.pdf', 'application/pdf', 204],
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
      findFirst: async () => ({ name: 'NDA', versions: [version] }),
    },
  } as unknown as Database
  const templates = createTemplateService(db, undefined)
  const ids = [randomUUID(), randomUUID()] as const

  await assert.rejects(
    templates.create(
      ...ids,
      { sourceType: 'pdf', name: 'NDA' },
      { buffer: Buffer.from('%PDF-1.7'), originalname: 'nda.pdf' },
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
