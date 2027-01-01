import assert from 'node:assert/strict'
import { test } from 'node:test'
import createQpdf from '@neslinesli93/qpdf-wasm'
import {
  ExtractionError,
  extractPdfText,
  type ExtractionFailure,
} from '../src/documents/pdf-text.js'
import { malformedPdf, pdf, textPdf } from './pdf-fixture.js'

const limits = { maxPages: 10, maxCharacters: 1000, timeoutMs: 30_000 }

function failsWith(failure: ExtractionFailure) {
  return (error: unknown) =>
    error instanceof ExtractionError && error.failure === failure
}

async function encrypted(document: string) {
  const qpdf = await createQpdf({
    locateFile: () =>
      import.meta.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
  })
  const fs = qpdf.FS as typeof qpdf.FS & {
    writeFile(path: string, bytes: Uint8Array): void
  }
  fs.writeFile('/in.pdf', Buffer.from(document))
  const args = ['--encrypt', 'secret', 'owner', '256', '--']
  assert.equal(qpdf.callMain([...args, '/in.pdf', '/out.pdf']), 0)
  return fs.readFile('/out.pdf')
}

test('extracts text page by page, keeping lines and pages without text', async () => {
  const pages = await extractPdfText(
    Buffer.from(
      textPdf(['Services agreement\nBetween A (Client) and B', '', 'Page 3']),
    ),
  )
  assert.deepEqual(pages, [
    'Services agreement\nBetween A (Client) and B',
    '',
    'Page 3',
  ])
})

test('reports documents that cannot be extracted', async () => {
  const cases: [string | Uint8Array, ExtractionFailure][] = [
    [pdf('scan'), 'no_text'],
    [malformedPdf, 'unreadable'],
    ['not a PDF', 'unreadable'],
    [await encrypted(textPdf(['Secret'])), 'password'],
  ]
  await Promise.all(
    cases.map(([data, failure]) =>
      assert.rejects(extractPdfText(Buffer.from(data)), failsWith(failure)),
    ),
  )
})

test('process startup failures remain retryable and resource limits are terminal', async () => {
  const temporary = Object.assign(new Error('spawn failed'), { code: 'EAGAIN' })
  await assert.rejects(
    extractPdfText(Buffer.alloc(0), limits, async () => {
      throw temporary
    }),
    (error) => error === temporary,
  )
  await assert.rejects(
    extractPdfText(Buffer.alloc(0), limits, async () => {
      throw new Error('too_large')
    }),
    failsWith('too_large'),
  )
})

test('stops at the page, text and time limits', async () => {
  const data = Buffer.from(textPdf(['First', 'Second']))
  await Promise.all([
    assert.rejects(
      extractPdfText(data, { ...limits, maxPages: 1 }),
      failsWith('too_large'),
    ),
    assert.rejects(
      extractPdfText(data, { ...limits, maxCharacters: 8 }),
      failsWith('too_large'),
    ),
    assert.rejects(
      extractPdfText(data, { ...limits, timeoutMs: 1 }),
      failsWith('timeout'),
    ),
  ])
})
