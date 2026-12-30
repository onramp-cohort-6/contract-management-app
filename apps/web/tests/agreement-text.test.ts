import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentText, richTextSchema } from '@pactly/contracts'
import {
  agreementFromPages,
  missingDetails,
} from '../features/contracts/agreement-text'
import { contractDefaults } from '../features/contracts/account-form'
import { createApiClient } from '../lib/api-client'

const agreement = agreementFromPages([
  { text: 'Services Agreement\n\n Counterparty: Acme Ltd ' },
  { text: '' },
  { text: 'Effective date: 2027-01-01\nContract value: 1,250.50 EUR' },
])

test('PDF pages become an editable agreement without blank lines', () => {
  assert.equal(
    documentText(richTextSchema.parse(agreement)),
    'Services Agreement\nCounterparty: Acme Ltd\nEffective date: 2027-01-01\nContract value: 1,250.50 EUR',
  )
  const long = agreementFromPages([{ text: 'line\n'.repeat(2500) }])
  assert.ok(richTextSchema.safeParse(long).success)
  assert.equal(documentText(long).split('\n').length, 2500)
})

test('agreement text fills empty details and keeps existing ones', () => {
  const empty = contractDefaults()
  const found = {
    title: 'Services Agreement',
    counterparty: 'Acme Ltd',
    effective: '2027-01-01',
    value: '1250.50',
  }
  assert.deepEqual(missingDetails(agreement, empty), found)
  // A new form starts with a default currency that nobody chose.
  assert.deepEqual(missingDetails(agreement, empty, true), {
    ...found,
    currency: 'EUR',
  })
  assert.deepEqual(
    missingDetails(
      agreement,
      { ...empty, title: 'Mine', counterparty: 'Mine', value: '1' },
      true,
    ),
    { effective: '2027-01-01' },
  )
  assert.deepEqual(missingDetails(undefined, empty), {})
})

test('a PDF is sent to the workspace and can be downloaded', async () => {
  const organizationId = 'b4108fdb-2d53-487f-a6e8-51a582f2ccf0'
  const uploadId = 'b4108fdb-2d53-487f-a6e8-51a582f2ccf1'
  const pages = [{ pageNumber: 1, text: 'Terms' }]
  const api = createApiClient('http://localhost:4001', async (url, init) => {
    if (init?.method === 'GET') {
      assert.equal(
        new URL(String(url)).pathname,
        `/organizations/${organizationId}/contracts/${uploadId}/document/pdf`,
      )
      return new Response('%PDF-')
    }
    assert.equal(
      new URL(String(url)).pathname,
      `/organizations/${organizationId}/contracts/pdf-uploads`,
    )
    assert.ok(init?.body instanceof FormData)
    assert.ok(init.body.get('file') instanceof File)
    return Response.json({ uploadId, pages })
  })
  const file = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })
  assert.deepEqual(await api.uploadContractPdf(organizationId, file), {
    uploadId,
    pages,
  })
  const saved = await api.downloadContractPdf(organizationId, uploadId)
  assert.equal(await saved.text(), '%PDF-')
})
