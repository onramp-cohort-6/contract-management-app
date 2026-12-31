import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentText, richTextSchema } from '@pactly/contracts'
import {
  agreementFromPages,
  agreementIssue,
  missingDetails,
} from '../features/contracts/agreement-text'
import {
  conflictMessage,
  extractDetails,
} from '../features/contracts/extract-fields'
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
  assert.deepEqual(missingDetails(agreement, empty), {
    found: {
      title: found.title,
      counterparty: found.counterparty,
      effective: found.effective,
    },
    conflicts: { currency: ['USD', 'EUR'], value: ['1250.50'] },
  })
  // A new form starts with a default currency that nobody chose.
  assert.deepEqual(missingDetails(agreement, empty, true).found, {
    ...found,
    currency: 'EUR',
  })
  assert.deepEqual(
    missingDetails(
      agreement,
      { ...empty, title: 'Mine', counterparty: 'Mine', value: '1' },
      true,
    ).found,
    { effective: '2027-01-01' },
  )
  assert.deepEqual(missingDetails(undefined, empty).found, {})
})

test('conflicting dates and amounts are reported instead of filled', () => {
  const cases = [
    // Repeating the same value is not a conflict.
    [
      'Effective date: 2027-01-01\nStart date: 2027-01-01\nAmount: 1,000 EUR\nTotal value: 1000.00',
      { effective: '2027-01-01', value: '1,000', currency: 'EUR' },
      {},
    ],
    [
      'Effective date: 2027-01-01\nStart date: 2027-02-01\nEnd date: 2027-12-31',
      { expiry: '2027-12-31' },
      { effective: ['2027-01-01', '2027-02-01'] },
    ],
    // A second date that cannot be read may be a different one.
    [
      'End date: 2027-12-31\nExpiry date: 31 March 2028',
      {},
      { expiry: ['2027-12-31', '31 March 2028'] },
    ],
    [
      'Start date: 2027-12-31\nEnd date: 2027-01-01',
      {},
      { effective: ['2027-12-31'], expiry: ['2027-01-01'] },
    ],
    [
      'Amount: 10,000 EUR\nContract value: 12,000 EUR',
      { currency: 'EUR' },
      { value: ['10,000 EUR', '12,000 EUR'] },
    ],
    [
      'Amount: 500 EUR\nContract value: 500 USD',
      {},
      { value: ['500 EUR', '500 USD'] },
    ],
    [
      'Currency: EUR\nCurrency: USD\nAmount: 500',
      {},
      { value: ['500'], currency: ['EUR', 'USD'] },
    ],
  ] as const
  for (const [text, fields, conflicts] of cases)
    assert.deepEqual(extractDetails(text), { fields, conflicts }, text)
  assert.match(
    conflictMessage({ value: ['10', '12'] }),
    /not filled in: Contract value \(10 \/ 12\)/,
  )
  assert.equal(conflictMessage({}), '')

  const pages = [{ text: 'End date: 2027-01-01\nAmount: 10\nTotal value: 12' }]
  const current = { ...contractDefaults(), effective: '2027-06-01' }
  // The end date contradicts the start date that is already entered.
  assert.deepEqual(missingDetails(agreementFromPages(pages), current), {
    found: {},
    conflicts: { expiry: ['2027-01-01'], value: ['10', '12'] },
  })
  // A populated field still needs a warning when the document contradicts itself.
  assert.deepEqual(
    missingDetails(agreementFromPages(pages), {
      ...current,
      expiry: '2027-12-31',
      value: '12',
    }),
    { found: {}, conflicts: { value: ['10', '12'] } },
  )
})

test('account review rejects ambiguous dates and compares amounts exactly', () => {
  const review = (text: string) =>
    missingDetails(agreementFromPages([{ text }]), contractDefaults(), true)
  for (const date of [
    '2027-01-01 / 2027-03-01',
    '2027-01-01; Start date: 2027-02-01',
  ]) {
    assert.deepEqual(review('Effective date: ' + date), {
      found: {},
      conflicts: { effective: [date] },
    })
  }
  const first = '999999999999999.01 USD'
  const second = '999999999999999.02 USD'
  const result = review(`Amount: ${first}\nTotal value: ${second}`)
  assert.deepEqual(result.conflicts.value, [first, second])
  assert.equal(result.found.value, undefined)
  assert.equal(
    review('Amount: 001,000.00 EUR\nTotal value: 1000').found.value,
    '001000.00',
  )
})

test('account review avoids conflicting currency pairs and preserves demo precedence', () => {
  for (const text of [
    'Amount: 500 EUR\nCurrency: USD',
    'Amount: 500 EUR\nAmount: 500 USD',
    'Amount: 500\nCurrency: EUR / USD',
  ]) {
    const result = missingDetails(
      agreementFromPages([{ text }]),
      contractDefaults(),
      true,
    )
    assert.deepEqual(result.found, {})
    assert.ok(result.conflicts.value)
    assert.ok(result.conflicts.currency)
  }
  assert.equal(
    extractDetails('Amount: 500 EUR\nCurrency: USD').fields.currency,
    'USD',
  )
  const manual = missingDetails(
    agreementFromPages([{ text: 'Amount: 500 EUR' }]),
    contractDefaults(),
  )
  assert.deepEqual(manual.found, {})
  assert.deepEqual(manual.conflicts.currency, ['USD', 'EUR'])
})

test('account review uses retained dates and accepts all API currency codes', () => {
  const review = (text: string, current = contractDefaults()) =>
    missingDetails(agreementFromPages([{ text }]), current, true)
  const dates = review('Effective date: 2027-01-01\nExpiry date: 2027-03-01', {
    ...contractDefaults(),
    effective: '2027-06-01',
  })
  assert.deepEqual(dates, { found: {}, conflicts: { expiry: ['2027-03-01'] } })
  assert.deepEqual(review('Amount: 100000\nCurrency: AED').found, {
    value: '100000',
    currency: 'AED',
  })
  assert.deepEqual(review('Amount: 100.1234 chf').found, {
    value: '100.1234',
    currency: 'CHF',
  })
  for (const [amount, currency] of [
    ['500EUR', 'EUR'],
    ['AED500', 'AED'],
    ['eur500 EUR', 'EUR'],
    ['\u20ac500EUR', 'EUR'],
    ['GBP500\u00a3', 'GBP'],
  ]) {
    assert.deepEqual(review('Amount: ' + amount).found, {
      value: '500',
      currency,
    })
  }
  for (const text of [
    'Amount: 500EUR\nCurrency: USD',
    'Amount: AED500\nCurrency: USD',
    'Amount: USD500EUR',
    'Amount: GBP 500 EUR',
    'Amount: AED500\nTotal value: 500CHF',
    'Amount: \u20ac500USD',
    'Amount: USD500\u00a3',
    'Amount: €500£',
    'Amount: €500 USD',
    'Amount: 500\nCurrency: unknown',
    'Amount: 500\nCurrency: AED / CHF',
    'Amount: 500\nCurrency:',
  ]) {
    const result = review(text)
    assert.deepEqual(result.found, {})
    assert.ok(result.conflicts.currency)
    assert.ok(result.conflicts.value)
  }
})

test('repeated review flags earlier suggestions without replacing entered values', () => {
  const empty = contractDefaults()
  const first = missingDetails(
    agreementFromPages([{ text: 'Amount: 100 EUR' }]),
    empty,
    true,
  )
  const current = { ...empty, ...first.found, title: 'My agreement' }
  const second = missingDetails(
    agreementFromPages([
      { text: 'Title: Other\nAmount: 100 EUR\nTotal value: 200 EUR' },
    ]),
    current,
    true,
  )
  assert.deepEqual(second.found, {})
  assert.deepEqual(second.conflicts.value, ['100 EUR', '200 EUR'])
  assert.match(
    conflictMessage(second.conflicts, true),
    /Review any previously filled details/,
  )
  assert.equal(current.title, 'My agreement')
  assert.equal(current.value, '100')
})

test('text that could not be saved is refused before it is used', () => {
  const arabic = 'عقد خدمات بين الطرفين\n'.repeat(2700)
  assert.ok(Buffer.byteLength(arabic) > 100 * 1024)
  assert.equal(agreementIssue(agreementFromPages([{ text: arabic }])), '')
  // Thousands of tiny lines need far more space than their text.
  const lines = agreementFromPages([{ text: 'a\n'.repeat(29_000) }])
  assert.match(agreementIssue(lines), /too large to save/)
  assert.match(agreementIssue(agreementFromPages([])), /too large to save/)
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
      assert.equal(new URL(String(url)).search, '?versionNumber=2')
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
  const saved = await api.downloadContractPdf(organizationId, uploadId, 2)
  assert.equal(await saved.text(), '%PDF-')
})
