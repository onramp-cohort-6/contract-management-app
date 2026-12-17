import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ContractDetail } from '../features/contracts/components/contract-detail'
import { ContractDetailSkeleton } from '../features/contracts/components/contract-detail-skeleton'
import { readContractQuery } from '../features/contracts/contract-query'
import { contractHref } from '../features/contracts/contract-routes'
import {
  activeWorkspaceContract,
  updateContractDetails,
} from '../features/contracts/contract-save'
import { initialDemoSession } from '../features/workspace/demo-session'
import { emptyContract } from '../lib/demo-data'

const contract = {
  ...emptyContract(),
  id: 'demo-contract',
  title: 'Demo contract',
  documentVersion: 2,
}
const [first, second] = initialDemoSession.organizations
const session = {
  ...initialDemoSession,
  organizations: [
    { ...first, contracts: [contract] },
    { ...second, contracts: [] },
  ],
}

test('detail lookup stays in the active workspace and requires demo access', () => {
  assert.equal(activeWorkspaceContract(session, contract.id), contract)
  assert.equal(activeWorkspaceContract(session, 'unknown'), undefined)
  assert.equal(
    activeWorkspaceContract({ ...session, orgId: second.id }, contract.id),
    undefined,
  )
  assert.equal(
    activeWorkspaceContract(
      { ...session, accessibleOrgIds: [second.id] },
      contract.id,
    ),
    undefined,
  )
  assert.equal(
    activeWorkspaceContract({ ...session, authenticated: false }, contract.id),
    undefined,
  )
})

test('detail mutations reject stale revisions, viewers, and actions from another workspace', () => {
  const generate = () => ({ ...contract, summaryGenerated: true })
  assert.throws(
    () =>
      updateContractDetails(
        session,
        first.id,
        { ...contract, documentVersion: 1 },
        generate,
      ),
    /contract has changed/,
  )
  assert.throws(
    () =>
      updateContractDetails(
        { ...session, role: 'Viewer' },
        first.id,
        contract,
        generate,
      ),
    /cannot edit/,
  )
  assert.throws(
    () =>
      updateContractDetails(
        { ...session, orgId: second.id },
        first.id,
        contract,
        generate,
      ),
    /cannot edit/,
  )

  const updated = updateContractDetails(
    { ...session, role: 'Editor' },
    first.id,
    contract,
    generate,
  )
  assert.equal(
    activeWorkspaceContract(updated, contract.id)?.summaryGenerated,
    true,
  )
  assert.equal(
    activeWorkspaceContract(session, contract.id)?.summaryGenerated,
    false,
  )
})

test('detail back link restores the filtered library and viewers lack write controls', () => {
  const query = readContractQuery(
    new URLSearchParams(
      'status=draft&search=demo&tag=Services&sort=title&direction=asc&page=2',
    ),
  )
  const detail = new URL(
    contractHref({ id: contract.id, query, template: 'demo-template' }),
    'https://example.test',
  )
  const backHref = contractHref({
    query: readContractQuery(detail.searchParams),
  })
  assert.equal(
    backHref,
    '/contracts?status=draft&search=demo&tag=Services&sort=title&direction=asc&page=2',
  )

  const markup = renderToStaticMarkup(
    createElement(ContractDetail, {
      contract,
      templates: [],
      canEdit: false,
      backHref,
      onEdit: () => {},
      onUpdate: () => false,
      onProcess: () => {},
      onStatus: () => {},
      onDownload: () => {},
    }),
  )
  assert.match(
    markup,
    /href="\/contracts\?status=draft&amp;search=demo[^"]*"[^>]*>/,
  )
  assert.doesNotMatch(
    markup,
    /Edit contract|Activate|Terminate|Retry processing/,
  )
  assert.match(
    renderToStaticMarkup(createElement(ContractDetailSkeleton)),
    /role="status" aria-label="Loading contract details"/,
  )
})
