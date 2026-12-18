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
  applyContractDetailPatch,
  updateContractDetails,
} from '../features/contracts/contract-save'
import {
  initialDemoSession,
  readDemoSession,
  writeDemoSession,
} from '../features/workspace/demo-session'
import { emptyContract, today } from '../lib/demo-data'
import { withMembershipRole } from './fixtures/demo-membership'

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
        withMembershipRole(session, 'Viewer'),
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
    withMembershipRole(session, 'Editor'),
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

const active = {
  ...contract,
  status: 'Active' as const,
  expiry: '2099-01-01',
  updated: '2000-01-01',
  history: [
    {
      from: 'Draft' as const,
      to: 'Active' as const,
      by: 'Reviewer',
      date: '2000-01-01',
    },
  ],
}

test('accepting a past expiry records one System transition and updates the modification date', () => {
  const fields = { expiry: '2000-02-01' }
  const next = applyContractDetailPatch(active, fields, session.profileName)

  assert.equal(next.expiry, fields.expiry)
  assert.equal(next.status, 'Expired')
  assert.equal(next.updated, today())
  assert.deepEqual(next.history, [
    ...active.history,
    { from: 'Active', to: 'Expired', by: 'System', date: next.updated },
  ])
  assert.deepEqual(
    applyContractDetailPatch(next, fields, session.profileName).history,
    next.history,
  )
})

test('future and current-day expiries keep Active and preserve other lifecycle states', () => {
  for (const expiry of ['2099-12-31', today()]) {
    const next = applyContractDetailPatch(
      active,
      { expiry },
      session.profileName,
    )
    assert.equal(next.status, 'Active')
    assert.deepEqual(next.history, active.history)
    assert.equal(next.updated, today())
  }

  for (const status of ['Draft', 'Expired', 'Terminated'] as const) {
    const next = applyContractDetailPatch(
      { ...active, status },
      { expiry: '2000-02-01' },
      session.profileName,
    )
    assert.equal(next.status, status)
    assert.deepEqual(next.history, active.history)
  }
})

test('other metadata patches stamp the date and preserve revision, history and status', () => {
  const original = {
    ...active,
    expiry: '2000-02-01',
    documentKey: 'sample-pdf',
  }
  const next = applyContractDetailPatch(
    original,
    { counterparty: 'Updated party' },
    session.profileName,
  )
  assert.deepEqual(next, {
    ...original,
    counterparty: 'Updated party',
    updated: today(),
  })
})

test('a failed storage write leaves the previous metadata, modification date and history intact', (t) => {
  const original = {
    ...session,
    organizations: [
      { ...first, contracts: [active] },
      session.organizations[1],
    ],
  }
  const stored = JSON.stringify(original)
  const previousStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    'sessionStorage',
  )
  t.after(() => {
    if (previousStorage)
      Object.defineProperty(globalThis, 'sessionStorage', previousStorage)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
  const setItem = t.mock.fn<(key: string, value: string) => void>(() => {
    throw new Error('Storage quota exceeded')
  })
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: () => stored, setItem },
  })

  const expiry = '2000-02-01'
  const updated = updateContractDetails(original, first.id, active, (current) =>
    applyContractDetailPatch(current, { expiry }, original.profileName),
  )
  assert.equal(writeDemoSession(updated), false)
  assert.equal(setItem.mock.callCount(), 1)
  const attempted = activeWorkspaceContract(updated, active.id)
  assert.equal(attempted?.expiry, expiry)
  assert.equal(attempted.status, 'Expired')
  assert.equal(attempted.updated, today())
  assert.equal(attempted.history.at(-1)?.by, 'System')
  assert.equal(setItem.mock.calls[0].arguments[1], JSON.stringify(updated))
  assert.equal(JSON.stringify(original), stored)
  const restored = readDemoSession()
  assert.ok(restored)
  assert.deepEqual(activeWorkspaceContract(restored, active.id), active)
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
