import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractFields } from '../features/contracts/extract-fields'
import {
  removeContract,
  saveContractDocument,
  saveContractDraft,
  type ContractDraft,
} from '../features/contracts/contract-save'
import { initialDemoSession } from '../features/workspace/demo-session'
import { emptyContract } from '../lib/demo-data'
import { deletePdf } from '../lib/demo-documents'
import { withMembershipRole } from './fixtures/demo-membership'

test('extracts unambiguous symbols and preserves explicit currency and signs', () => {
  const cases = [
    ['Amount: € -1,250.50', '-1,250.50', 'EUR'],
    ['Amount: -£1,250.50', '-1,250.50', 'GBP'],
    ['Amount: 250 £', '250', 'GBP'],
    ['Currency: CAD\nAmount: €500 GBP', '500', 'CAD'],
    ['Amount: € 500 GBP', '500', 'GBP'],
    ['Amount: 150000000 LBP', '150000000', 'LBP'],
    ['Amount: $ -250', '-250', undefined],
    ['Amount: USD 250 CAD', '250', undefined],
    ['Amount: €250 £', '250', undefined],
    ['Amount: EUR 1.234', undefined, 'EUR'],
  ] as const
  for (const [input, value, currency] of cases) {
    const extracted = extractFields(input)
    assert.equal(extracted.value, value, input)
    assert.equal(extracted.currency, currency, input)
  }
})

function replacement() {
  const original = {
    ...emptyContract(),
    id: 'contract',
    documentVersion: 1,
    documentKey: 'old-pdf',
  }
  const org = { ...initialDemoSession.organizations[0], contracts: [original] }
  const session = {
    ...initialDemoSession,
    organizations: [org],
    pendingPdfDeletes: ['new-pdf'],
  }
  const draft: ContractDraft = {
    ...original,
    originalDocument: original,
    documentVersion: 2,
    documentKey: 'new-pdf',
  }
  return { session, org, draft }
}

test('replacement retires the old key in the same session update and rejects stale drafts', () => {
  const { session, org, draft } = replacement()
  const next = saveContractDraft(session, org.id, draft)
  assert.deepEqual(next.pendingPdfDeletes, ['old-pdf'])
  assert.equal(next.organizations[0].contracts[0].documentKey, 'new-pdf')
  assert.equal(session.organizations[0].contracts[0].documentKey, 'old-pdf')
  assert.throws(
    () => saveContractDraft(next, org.id, draft),
    /contract has changed/,
  )
  assert.throws(
    () =>
      saveContractDraft(
        { ...next, organizations: [{ ...org, contracts: [] }] },
        org.id,
        draft,
      ),
    /contract has changed/,
  )
  assert.deepEqual(next.pendingPdfDeletes, ['old-pdf'])
})

test('waits for staged PDF storage and retains the key after a failed record save', async () => {
  const { session, org, draft } = replacement()
  const upload = Promise.withResolvers<void>()
  const calls: string[] = []
  const recordError = new Error('Record write failed')

  const operation = saveContractDocument(
    new File(['%PDF-'], 'example.pdf'),
    (key) => {
      calls.push('commit')
      assert.equal(key, 'new-pdf')
      assert.deepEqual(
        saveContractDraft(session, org.id, draft).pendingPdfDeletes,
        ['old-pdf'],
      )
      throw recordError
    },
    {
      stage: () => {
        calls.push('stage:new-pdf')
        return 'new-pdf'
      },
      save: async (_file, key) => {
        calls.push(`upload:${key}`)
        await upload.promise
      },
    },
  )
  assert.deepEqual(calls, ['stage:new-pdf', 'upload:new-pdf'])
  upload.resolve()
  await assert.rejects(operation, recordError)
  assert.deepEqual(calls, ['stage:new-pdf', 'upload:new-pdf', 'commit'])
  assert.deepEqual(session.pendingPdfDeletes, ['new-pdf'])
})

test('contract mutations enforce the current simulated workspace role', () => {
  const { session, org, draft } = replacement()
  const original = org.contracts[0]
  assert.throws(
    () =>
      saveContractDraft(withMembershipRole(session, 'Viewer'), org.id, draft),
    /cannot edit/,
  )
  assert.throws(
    () =>
      saveContractDraft({ ...session, authenticated: false }, org.id, draft),
    /cannot edit/,
  )
  assert.throws(
    () => saveContractDraft({ ...session, orgId: 'another' }, org.id, draft),
    /cannot edit/,
  )
  assert.throws(
    () =>
      saveContractDraft({ ...session, accessibleOrgIds: [] }, org.id, draft),
    /cannot edit/,
  )
  assert.equal(
    saveContractDraft(withMembershipRole(session, 'Editor'), org.id, draft)
      .organizations[0].contracts[0].documentKey,
    'new-pdf',
  )
  assert.throws(
    () =>
      removeContract(withMembershipRole(session, 'Editor'), org.id, original),
    /cannot delete/,
  )
  const replaced = saveContractDraft(session, org.id, draft)
  assert.throws(
    () => removeContract(replaced, org.id, original),
    /contract has changed/,
  )
  const deleted = removeContract(session, org.id, original)
  assert.deepEqual(deleted.organizations[0].contracts, [])
  assert.deepEqual(deleted.pendingPdfDeletes, ['new-pdf', 'old-pdf'])
})

test('shared storage refuses physical deletion when cross-tab references are unknown', async () => {
  await assert.rejects(deletePdf('old-pdf'), /retained in browser storage/)
})
