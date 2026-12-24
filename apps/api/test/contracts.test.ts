import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  contractListQuerySchema,
  createContractRequestSchema,
  deleteContractRequestSchema,
  updateContractRequestSchema,
} from '@pactly/contracts'

const base = { title: 'Services Agreement', counterparty: 'Acme' }
const creates = (fields: object) =>
  createContractRequestSchema.safeParse({ ...base, ...fields }).success
const updates = (fields: object) =>
  updateContractRequestSchema.safeParse({ version: 1, ...fields }).success

test('contract creation normalizes text and applies defaults', () => {
  assert.deepEqual(
    createContractRequestSchema.parse({
      title: '  Services Agreement ',
      counterparty: ' Acme ',
      paymentTerms: '   ',
      notes: ' Renew early ',
    }),
    {
      ...base,
      paymentTerms: null,
      notes: 'Renew early',
      status: 'draft',
      tags: [],
    },
  )
})

test('contract creation rejects missing, oversized, unsafe and unknown input', () => {
  assert(creates({}))
  assert(creates({ title: 'a'.repeat(250) }))
  for (const fields of [
    { title: ' ' },
    { counterparty: undefined },
    { title: 'a'.repeat(251) },
    { notes: 'a\u0000b' },
    { tags: ['a\u0000b'] },
    { status: 'Active' },
    { tenantId: 'b4108fdb-2d53-487f-a6e8-51a582f2ccf0' },
  ])
    assert.equal(creates(fields), false, JSON.stringify(fields))
})

test('contract dates must be real, supported and in order', () => {
  assert(creates({ effectiveDate: '2026-01-01', expiryDate: '2026-01-01' }))
  assert(creates({ effectiveDate: '2028-02-29', expiryDate: null }))
  for (const fields of [
    { effectiveDate: '2026-02-29' },
    { expiryDate: '2026-1-1' },
    { expiryDate: '2026-01-01T00:00:00Z' },
    { effectiveDate: '0000-01-01' },
    { effectiveDate: '2026-01-02', expiryDate: '2026-01-01' },
  ])
    assert.equal(creates(fields), false, JSON.stringify(fields))
})

test('contract values are exact decimal strings paired with a currency', () => {
  for (const value of ['0', '1250.5', '999999999999999.9999'])
    assert(creates({ value, currency: 'LBP' }), value)
  assert(creates({ currency: 'USD' }))
  for (const fields of [
    { value: '100' },
    { value: '100', currency: null },
    { value: '100', currency: 'usd' },
    { value: 100, currency: 'USD' },
    ...['-1', '1.00001', '1e5', '1,000', 'NaN', '', '1234567890123456'].map(
      (value) => ({ value, currency: 'USD' }),
    ),
  ])
    assert.equal(creates(fields), false, JSON.stringify(fields))
})

test('contract tags are normalized and keep the first spelling', () => {
  const { tags } = createContractRequestSchema.parse({
    ...base,
    tags: ['Services', '  Legal   review ', 'services', 'LEGAL REVIEW', 'IT'],
  })
  assert.deepEqual(tags, ['Services', 'Legal review', 'IT'])
  assert.equal(creates({ tags: [' '] }), false)
  assert.equal(creates({ tags: ['a'.repeat(81)] }), false)
  assert.equal(
    creates({ tags: Array.from({ length: 21 }, (_, index) => `t${index}`) }),
    false,
  )
})

test('delete requires exactly the positive revision last read', () => {
  assert.deepEqual(deleteContractRequestSchema.parse({ version: 2 }), {
    version: 2,
  })
  for (const body of [
    {},
    { version: 0 },
    { version: 1.5 },
    { version: '1' },
    { version: 1, tenantId: 'other' },
  ])
    assert.equal(deleteContractRequestSchema.safeParse(body).success, false)
})

test('list filters enforce inclusive dates and limits without dropping input', () => {
  const date = '2027-01-01'
  const tag = Array.from({ length: 20 }, (_, i) => `tag-${i}`)
  assert.deepEqual(
    contractListQuerySchema.parse({
      search: 'a'.repeat(250),
      tag,
      expiryFrom: date,
      expiryTo: date,
    }).tag,
    tag,
  )
  assert.ok(contractListQuerySchema.safeParse({ expiryFrom: date }).success)
  assert.ok(contractListQuerySchema.safeParse({ expiryTo: date }).success)
  for (const filters of [
    { search: 'a'.repeat(251) },
    { tag: [...tag, 'extra'] },
    { expiryFrom: date, expiryTo: '2026-12-31' },
  ])
    assert.equal(contractListQuerySchema.safeParse(filters).success, false)
})

test('contract updates require a version and at least one change', () => {
  assert(updates({ notes: null }))
  assert(updates({ tags: [] }))
  assert.deepEqual(
    updateContractRequestSchema.parse({ version: 2, status: 'active' }),
    { version: 2, status: 'active' },
  )
  assert.equal(updates({}), false)
  assert.equal(updates({ title: undefined }), false)
  assert.equal(updates({ title: null }), false)
  assert.equal(updates({ title: 'New', version: undefined }), false)
  assert.equal(updates({ title: 'New', version: 0 }), false)
  assert.equal(updates({ value: '5', currency: null }), false)
  assert.equal(
    updates({ effectiveDate: '2026-01-02', expiryDate: '2026-01-01' }),
    false,
  )
  // The stored record may already hold the other half of the pair.
  assert(updates({ value: '5' }))
  assert(updates({ expiryDate: '2026-01-01' }))
})

test('contract list queries parse URL values and bound pagination', () => {
  assert.deepEqual(contractListQuerySchema.parse({}), {
    search: '',
    tag: [],
    sort: 'updated',
    direction: 'desc',
    page: 1,
    pageSize: 8,
  })
  const parsed = contractListQuerySchema.parse({
    search: ' acme ',
    tag: 'Services',
    page: '3',
    pageSize: '100',
  })
  assert.equal(parsed.search, 'acme')
  assert.deepEqual(parsed.tag, ['Services'])
  assert.equal(parsed.page, 3)
  assert.deepEqual(
    contractListQuerySchema.parse({ tag: ['Services', 'IT'] }).tag,
    ['Services', 'IT'],
  )
  for (const query of [
    { page: '0' },
    { page: '1.5' },
    { page: 'x' },
    { pageSize: '101' },
    { status: 'expiring-soon' },
    { sort: 'value' },
    { expiryFrom: 'tomorrow' },
    { tenantId: 'other' },
  ])
    assert.equal(
      contractListQuerySchema.safeParse(query).success,
      false,
      JSON.stringify(query),
    )
})
