import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  readContractQuery,
  queryParams,
  filterContracts,
  validDate,
} from '@/features/contracts/contract-query'
import { extractFields, SAMPLE_TEXT } from '@/features/contracts/extract-fields'
import {
  daysUntil,
  emptyContract,
  initialOrganizations,
  type Contract,
} from '@/lib/demo-data'
import { changeContractStatus } from '@/features/contracts/contract-status'
import { documentPages } from '@/features/contracts/document-pages'
import { parseDemoSession } from '@/features/workspace/demo-session'
import { validatePdf } from '@/lib/demo-documents'

const read = (query = '') => readContractQuery(new URLSearchParams(query))
const sample = (id: string, patch: Partial<Contract> = {}): Contract => ({
  ...emptyContract(),
  id,
  title: id,
  counterparty: 'Cedar',
  ...patch,
})
const data = [
  sample('Alpha', {
    status: 'Draft',
    tags: ['Legal', 'NDA'],
    expiry: '2027-01-01',
  }),
  sample('Beta', { status: 'Active', tags: ['Finance'], expiry: '2027-02-28' }),
  sample('Gamma', {
    status: 'Active',
    tags: ['Legal', 'Finance'],
    expiry: '2027-03-01',
  }),
  sample('Delta', { status: 'Draft', tags: [] }),
]
test('query round trip preserves multi-tags, dates, sorting, search and pagination', () => {
  const q = read(
    'status=draft&tag=Legal&tag=NDA&expiryFrom=2027-01-01&expiryTo=2027-03-01&sort=title&direction=asc&search=Cedar&page=2',
  )
  assert.deepEqual(read(queryParams(q).toString()), q)
  assert.equal(q.status, 'Draft')
  assert.deepEqual(q.tags, ['Legal', 'NDA'])
  assert.equal(q.page, 2)
})
test('unknown query values and invalid dates fall back safely', () => {
  const q = read(
    'status=unknown&sort=x&direction=x&page=-2&expiryFrom=2027-02-30&expiryTo=bad&tag=Legal&tag=Legal',
  )
  assert.equal(q.status, 'All')
  assert.equal(q.sort, 'updated')
  assert.equal(q.page, 1)
  assert.equal(q.from, '')
  assert.equal(q.to, '')
  assert.deepEqual(q.tags, ['Legal'])
  assert.equal(validDate('2028-02-29'), true)
})
test('status and multi-tag ANY filter combine', () =>
  assert.deepEqual(
    filterContracts(
      data,
      read('status=active&tag=NDA&tag=Finance&sort=title&direction=asc'),
    ).map((c) => c.id),
    ['Beta', 'Gamma'],
  ))
test('date range endpoints are inclusive and missing expiry is excluded', () =>
  assert.deepEqual(
    filterContracts(
      data,
      read(
        'expiryFrom=2027-01-01&expiryTo=2027-02-28&sort=expiryDate&direction=asc',
      ),
    ).map((c) => c.id),
    ['Alpha', 'Beta'],
  ))
test('one-sided dates and reverse sort work; blank expiry remains last', () => {
  assert.deepEqual(
    filterContracts(data, read('expiryFrom=2027-02-01&sort=expiryDate')).map(
      (c) => c.id,
    ),
    ['Gamma', 'Beta'],
  )
  assert.deepEqual(
    filterContracts(data, read('sort=expiryDate')).map((c) => c.id),
    ['Gamma', 'Beta', 'Alpha', 'Delta'],
  )
})
test('search is case insensitive and combines with status', () =>
  assert.deepEqual(
    filterContracts(data, read('search=alPHa&status=draft')).map((c) => c.id),
    ['Alpha'],
  ))
test('dashboard expiring soon uses same eligibility rule', () => {
  const contracts = initialOrganizations[0].contracts
  assert.deepEqual(
    filterContracts(contracts, read('status=expiring-soon'))
      .map((c) => c.id)
      .sort(),
    ['c1', 'c2', 'c3'],
  )
})
test('demo extraction fills only fields explicitly present including LBP', () =>
  assert.deepEqual(extractFields(SAMPLE_TEXT), {
    title: 'Software Services Agreement',
    counterparty: 'Cedar Digital',
    effective: '2027-01-01',
    expiry: '2027-12-31',
    value: '150000000',
    currency: 'LBP',
    payment: 'Net 30 days after receipt of invoice.',
    renewal: 'Renewal requires written agreement by both parties.',
  }))
test('invalid and missing extraction values are not invented', () =>
  assert.deepEqual(
    extractFields(
      'Counterparty: Cedar\nExpiry date: 2027-02-31\nAmount: available on request 500',
    ),
    { counterparty: 'Cedar' },
  ))
test('PDF type and size checks reject invalid files', () => {
  assert.equal(
    validatePdf(
      new File(['%PDF-1.4'], 'sample.pdf', { type: 'application/pdf' }),
    ),
    '',
  )
  assert.notEqual(
    validatePdf(new File(['abc'], 'sample.txt', { type: 'text/plain' })),
    '',
  )
  assert.notEqual(
    validatePdf(new File([], 'empty.pdf', { type: 'application/pdf' })),
    '',
  )
})

test('day counts use calendar dates across a daylight-saving transition', () => {
  const previous = process.env.TZ
  process.env.TZ = 'Europe/Bucharest'
  try {
    assert.equal(daysUntil('2027-10-31', new Date(2027, 9, 30, 23)), 1)
    assert.equal(daysUntil('2027-10-30', new Date(2027, 9, 31, 1)), -1)
    const afterTransition = new Date(2027, 10, 1, 12)
    assert.equal(new Date(2027, 9, 31).getTimezoneOffset(), -180)
    assert.equal(afterTransition.getTimezoneOffset(), -120)
    assert.equal(daysUntil('2027-10-31', afterTransition), -1)
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

test('activating a past-due contract records the resulting expiry once', () => {
  const draft = sample('Past due', { expiry: '2027-10-01' })
  const expired = changeContractStatus(draft, 'Active', 'Sarah', '2027-10-02')
  assert.equal(expired.status, 'Expired')
  assert.deepEqual(expired.history, [
    { from: 'Draft', to: 'Expired', by: 'System', date: '2027-10-02' },
  ])
  assert.equal(
    changeContractStatus(expired, 'Active', 'Sarah', '2027-10-02').history
      .length,
    1,
  )
})

test('saved sessions validate nested records and recover interrupted legacy processing', () => {
  const contract = { ...emptyContract(), processing: 'Processing' }
  const org = { ...initialOrganizations[0], contracts: [contract] }
  const saved = {
    organizations: [org],
    accessibleOrgIds: [org.id],
    orgId: org.id,
    role: 'Owner',
    profileName: 'Sarah',
    profileEmail: initialOrganizations[0].members[0].email,
    authenticated: true,
  }
  assert.equal(
    parseDemoSession(saved)?.organizations[0].contracts[0].processing,
    'Pending',
  )
  assert.equal(contract.processing, 'Processing')
  assert.equal(
    parseDemoSession({
      ...saved,
      organizations: [{ ...org, contracts: [null] }],
    }),
    null,
  )
})

test('a document starting with a termination heading has no empty first page', () => {
  assert.deepEqual(documentPages('4. TERMINATION\nA single clause.'), [
    '4. TERMINATION\nA single clause.',
  ])
})
