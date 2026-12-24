import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ContractRecord } from '@pactly/contracts'
import { AccountContractDetail } from '../features/contracts/components/account-contract-detail'
import { contractDetails } from '../features/contracts/account-contracts'
import { createApiClient } from '../lib/api-client'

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
  // Documents and AI are not connected to account workspaces.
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
    /Invalid UUID/,
  )
  assert.deepEqual(paths, [
    `/organizations/${organizationId}/contracts/${record.id}`,
  ])
})
