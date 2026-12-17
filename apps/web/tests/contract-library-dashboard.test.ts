import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ContractsPage } from '../features/contracts/components/contracts-page'
import { readContractQuery } from '../features/contracts/contract-query'
import { Dashboard } from '../features/dashboard/components/dashboard'
import { dateFromNow, emptyContract } from '../lib/demo-data'

const contract = {
  ...emptyContract(),
  title: 'Upcoming sample agreement',
  counterparty: 'Example company',
  status: 'Active' as const,
  expiry: dateFromNow(5),
}
const noop = () => {}

test('the filtered library shows contract names as text and exposes no viewer edit entry', () => {
  const markup = renderToStaticMarkup(
    createElement(ContractsPage, {
      contracts: [
        contract,
        { ...contract, id: 'other', title: 'Other agreement' },
      ],
      query: readContractQuery(new URLSearchParams('search=Upcoming')),
      onChange: noop,
      onClear: noop,
      onAdd: noop,
      onEdit: noop,
      onDownload: noop,
      onDelete: noop,
      canEdit: false,
      owner: false,
    }),
  )
  assert.match(markup, /<span[^>]*>Upcoming sample agreement<\/span>/)
  assert.doesNotMatch(markup, /Other agreement|View contract|Add contract/)
  assert.match(markup, /role="columnheader"/)
  assert.match(markup, /aria-label="Sort contracts"/)
})

test('the dashboard keeps upcoming dates and counterparties without a detail action', () => {
  const markup = renderToStaticMarkup(
    createElement(Dashboard, {
      contracts: [contract],
      canEdit: true,
      onAdd: noop,
      onFilter: noop,
    }),
  )
  const upcoming = markup.match(/<ul[^>]*>[\s\S]*?<\/ul>/)?.[0] ?? ''
  assert.match(upcoming, /Upcoming sample agreement/)
  assert.match(upcoming, /Example company/)
  assert.match(upcoming, /<time\b/)
  assert.doesNotMatch(upcoming, /<(?:a|button)\b/)
})
