import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ContractRecord } from '@pactly/contracts'
import { AccountContractDetail } from '../features/contracts/components/account-contract-detail'
import { ContractLibraryView } from '../features/contracts/components/contract-library-view'
import {
  accountDaysRemaining,
  accountListFilters,
  accountTagSelection,
  contractDetails,
  contractListRequest,
  contractRow,
} from '../features/contracts/account-contracts'
import { readContractQuery } from '../features/contracts/contract-query'
import { contractHref } from '../features/contracts/contract-routes'
import { ApiError, createApiClient } from '../lib/api-client'

const record: ContractRecord = {
  id: randomUUID(),
  title: 'Master services agreement',
  counterparty: 'Acme Technologies',
  status: 'active',
  effectiveDate: '2027-01-01',
  expiryDate: '2099-12-31',
  value: '123456789012345.6789',
  currency: 'EUR',
  paymentTerms: 'Net 30 days',
  renewalTerms: 'Renews yearly',
  notes: 'First line\nSecond line',
  tags: ['Legal', 'Services'],
  version: 3,
  createdAt: '2027-01-02T08:00:00.000Z',
  updatedAt: '2027-02-03T08:00:00.000Z',
  history: [],
}
const render = (contract: ContractRecord) =>
  renderToStaticMarkup(createElement(AccountContractDetail, { contract }))

test('the account overview shows every saved contract detail', () => {
  const markup = render(record)
  for (const text of [
    'Master services agreement',
    'Acme Technologies',
    'Active',
    'Jan 1, 2027',
    'Dec 31, 2099',
    'EUR 123,456,789,012,345.6789',
    'Net 30 days',
    'Renews yearly',
    'First line\nSecond line',
    'Legal',
    'Services',
    'Last updated Feb 3, 2027',
  ])
    assert.ok(markup.includes(text), text)
  // The account overview omits demo processing and analysis controls.
  assert.doesNotMatch(markup, /AI-extracted|Processing|Download/)
})

test('missing optional details have readable placeholders', () => {
  const empty = {
    ...record,
    status: 'draft' as const,
    effectiveDate: null,
    expiryDate: null,
    value: null,
    currency: null,
    paymentTerms: null,
    renewalTerms: null,
    notes: null,
    tags: [],
  }
  const markup = render(empty)
  assert.equal(markup.match(/Not specified/g)?.length, 5)
  assert.match(markup, /No tags added/)
  assert.match(markup, /No internal notes added/)
  assert.doesNotMatch(markup, /null|undefined|Invalid Date/)
  for (const [value, expected] of [
    ['0', '0'],
    ['999', '999'],
    ['1000.5', '1,000.50'],
  ])
    assert.equal(contractDetails({ ...record, value }).value, expected)
})

test('a contract is read from its own organization path', async () => {
  const organizationId = randomUUID()
  const paths: string[] = []
  const api = createApiClient('http://localhost:4001', async (url, request) => {
    assert.equal(request?.method, 'GET')
    paths.push(new URL(String(url)).pathname)
    return Response.json({ contract: record })
  })
  assert.deepEqual(await api.contract(organizationId, record.id), {
    contract: record,
  })
  assert.throws(
    () => api.contract(organizationId, '../members'),
    /This link or record is invalid/,
  )
  assert.deepEqual(paths, [
    `/organizations/${organizationId}/contracts/${record.id}`,
  ])
})

const query = (text = '') => readContractQuery(new URLSearchParams(text))
const list = (
  options: {
    empty?: boolean
    search?: string
    unavailable?: boolean
    loading?: boolean
    organizationId?: string
  } = {},
) =>
  renderToStaticMarkup(
    createElement(ContractLibraryView, {
      rows: options.empty ? [] : [contractRow(record)],
      total: options.empty ? 0 : 1,
      libraryEmpty: Boolean(options.empty && !options.search),
      unavailable: options.unavailable,
      loading: options.loading,
      organizationId: options.organizationId,
      tags: record.tags,
      query: query(options.search),
      onChange: () => {},
      onClear: () => {},
      onOpen: () => {},
    }),
  )

test('the account list links to contracts and offers no unavailable actions', () => {
  const markup = list({ search: 'search=services&page=1' })
  assert.match(
    markup,
    new RegExp(`href="/contracts/${record.id}\\?search=services"`),
  )
  for (const text of ['Acme Technologies', 'Active', 'Dec 31, 2099', 'Legal'])
    assert.ok(markup.includes(text), text)
  assert.doesNotMatch(markup, /Processing<|Add contract/)
  assert.match(list({ empty: true }), /Your contract library is empty/)
  // A failed load must not look like an empty library.
  assert.doesNotMatch(
    list({ empty: true, unavailable: true }),
    /library is empty|Showing 0/,
  )
  assert.match(
    list({ empty: true, search: 'search=x' }),
    /No matching contracts/,
  )
})

test('list filters become an API query', () => {
  const request = (text: string) =>
    contractListRequest(query(text), new Date('2027-03-10T23:50:00Z'))
  assert.deepEqual(request(''), {
    search: '',
    status: undefined,
    tag: [],
    expiryFrom: undefined,
    expiryTo: undefined,
    sort: 'updated',
    direction: 'desc',
    page: 1,
    pageSize: 8,
  })
  assert.equal(request('status=terminated').status, 'terminated')
  // Expiring soon means active and ending within 30 days, inside any range.
  for (const [range, from, to] of [
    ['', '2027-03-10', '2027-04-09'],
    ['&expiryFrom=2027-01-01&expiryTo=2027-12-31', '2027-03-10', '2027-04-09'],
    ['&expiryFrom=2027-03-20&expiryTo=2027-03-25', '2027-03-20', '2027-03-25'],
  ]) {
    const { status, expiryFrom, expiryTo } = request(
      'status=expiring-soon' + range,
    )
    assert.deepEqual([status, expiryFrom, expiryTo], ['active', from, to])
  }
})

test('account links preserve the workspace, filters and page on return', () => {
  const organizationId = randomUUID()
  const search = 'search=services&page=2'
  const markup = list({ organizationId, search })
  assert.ok(
    markup.includes(
      `href="/contracts/${record.id}?search=services&amp;page=2&amp;organizationId=${organizationId}"`,
    ),
  )
  assert.equal(
    contractHref({ organizationId, query: query(search) }),
    `/contracts?${search}&organizationId=${organizationId}`,
  )
  assert.equal(contractHref({ id: 'c1' }), '/contracts/c1')
})

test('pending results hide old rows, empty messages and pagination', () => {
  for (const empty of [true, false]) {
    const markup = list({ empty, loading: true, search: 'page=2&search=new' })
    assert.match(markup, /Loading contracts/)
    assert.doesNotMatch(
      markup,
      /Acme Technologies|View contract|No matching contracts|library is empty|Showing |Next page|Previous page/,
    )
    assert.match(markup, /Search contracts/)
  }
  const cleared = list({
    loading: true,
    search: '',
    organizationId: randomUUID(),
  })
  assert.match(cleared, /Search contracts/)
  assert.match(cleared, /Loading contracts/)
  assert.doesNotMatch(
    cleared,
    /Acme Technologies|Showing |No matching contracts/,
  )
})

test('account tags use stored spelling and count case variants once, while demo tags stay distinct', () => {
  const search = 'tag=legal&tag=LEGAL&tag=Unknown&tag=unknown'
  assert.deepEqual(accountTagSelection(query(search).tags, record.tags), [
    'Legal',
    'Unknown',
  ])
  const account = list({ search, organizationId: randomUUID() })
  assert.match(account, /2 selected/)
  assert.match(account, /Remove tag Legal"/)
  assert.doesNotMatch(account, /Remove tag (legal|LEGAL|unknown)"/)
  assert.match(list({ search }), /4 selected/)
  const tags = [
    'Legal',
    'legal',
    ...Array.from({ length: 19 }, (_, i) => `tag-${i}`),
  ]
  assert.equal(accountListFilters({ ...query(), tags }).request?.tag.length, 20)
})

test('pasted filters retain all values and show limits instead of truncating', () => {
  const tags = Array.from({ length: 20 }, (_, i) => `tag-${i}`)
  const valid = { ...query(), tags, search: 'a'.repeat(250) }
  assert.deepEqual(accountListFilters(valid).request?.tag, tags)
  assert.equal(accountListFilters(valid).request?.search, valid.search)
  assert.match(
    accountListFilters({ ...valid, tags: [...tags, 'last'] }).error ?? '',
    /20 tags/,
  )
  assert.match(
    accountListFilters({ ...valid, search: 'a'.repeat(251) }).error ?? '',
    /250 characters/,
  )
  assert.match(
    accountListFilters(query('expiryFrom=2027-02-01&expiryTo=2027-01-01'))
      .error ?? '',
    /End date/,
  )
  assert.equal(
    accountListFilters(
      query('status=expiring-soon&expiryTo=2026-12-31'),
      new Date('2027-01-01T00:00:00Z'),
    ).empty,
    true,
  )
})

test('account expiry windows and remaining days use the same UTC date', () => {
  for (const time of [
    '2027-01-01T01:30:00+03:00',
    '2026-12-30T23:30:00-02:00',
  ]) {
    const now = new Date(time)
    const filters = contractListRequest(query('status=expiring-soon'), now)
    assert.equal(filters.expiryFrom, '2026-12-31')
    assert.equal(filters.expiryTo, '2027-01-30')
    assert.equal(accountDaysRemaining('2027-01-01', now), 1)
    assert.equal(accountDaysRemaining('2026-12-31', now), 0)
    assert.equal(accountDaysRemaining(null, now), null)
  }
})

test('account deletion sends the observed version and surfaces a stale conflict', async () => {
  const organizationId = randomUUID()
  let calls = 0
  const api = createApiClient('http://localhost:4001', async (url, request) => {
    assert.equal(
      new URL(String(url)).pathname,
      `/organizations/${organizationId}/contracts/${record.id}`,
    )
    assert.equal(request?.method, 'DELETE')
    assert.equal(new Headers(request?.headers).get('X-Pactly-CSRF'), '1')
    assert.deepEqual(JSON.parse(String(request?.body)), {
      version: record.version,
    })
    calls++
    return calls === 1
      ? Response.json(
          { error: 'Changed', code: 'contract_version_conflict' },
          { status: 409 },
        )
      : new Response(null, { status: 204 })
  })
  assert.throws(() => api.deleteContract(organizationId, record.id, 0))
  await assert.rejects(
    api.deleteContract(organizationId, record.id, record.version),
    (error) =>
      error instanceof ApiError &&
      error.status === 409 &&
      error.code === 'contract_version_conflict',
  )
  await api.deleteContract(organizationId, record.id, record.version)
  assert.equal(calls, 2)
})

test('the contract list and tags are read from their organization', async () => {
  const organizationId = randomUUID()
  const urls: URL[] = []
  const api = createApiClient('http://localhost:4001', async (url) => {
    urls.push(new URL(String(url)))
    return Response.json(
      urls.length === 1
        ? { contracts: [record], total: 1, page: 2, pageSize: 8 }
        : { tags: ['Legal'] },
    )
  })
  const page = await api.contracts(
    organizationId,
    contractListRequest(query('search=a%26b&tag=Legal&tag=R%26D&page=2')),
  )
  assert.equal(page.contracts[0].title, record.title)
  assert.deepEqual(await api.tags(organizationId), { tags: ['Legal'] })
  assert.equal(urls[0].pathname, `/organizations/${organizationId}/contracts`)
  assert.equal(urls[0].searchParams.get('search'), 'a&b')
  assert.deepEqual(urls[0].searchParams.getAll('tag'), ['Legal', 'R&D'])
  assert.equal(urls[0].searchParams.get('page'), '2')
  assert.equal(urls[0].searchParams.has('status'), false)
  assert.equal(urls[1].pathname, `/organizations/${organizationId}/tags`)
})
