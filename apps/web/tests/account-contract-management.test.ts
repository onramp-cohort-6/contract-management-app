import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { zodResolver } from '@hookform/resolvers/zod'
import { createAccountQueryClient } from '../components/account-query-provider'
import {
  accountFormSchema,
  contractDefaults,
} from '../features/contracts/account-form'
import {
  pendingCreation,
  saveContract,
} from '../features/contracts/account-mutations'
import {
  contractKeys,
  listOptions,
  refreshContracts,
  tagOptions,
} from '../features/contracts/account-queries'
import { readContractQuery } from '../features/contracts/contract-query'
import { createApiClient, ApiError } from '../lib/api-client'
import type { AccountRequest } from '../features/auth/session-client'

const scope = {
  userId: randomUUID(),
  revision: randomUUID(),
  organizationId: randomUUID(),
}
const query = readContractQuery(new URLSearchParams('search=services'))
const fields = {
  ...contractDefaults(),
  title: ' Agreement ',
  counterparty: 'Company',
  effective: '2027-01-01',
  expiry: '2027-12-31',
  currency: 'LBP',
  value: '123456789012345.4321',
  tags: ['Legal', 'legal', ''],
  notes: 'Private notes',
}
const values = accountFormSchema.parse(fields)
const record = {
  ...values,
  id: randomUUID(),
  version: 4,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  history: [],
  effectiveDate: fields.effective,
  expiryDate: fields.expiry,
  currency: fields.currency,
  value: fields.value,
  paymentTerms: null,
  renewalTerms: null,
  notes: fields.notes,
}

test('the form resolver maps API validation to the existing controls and preserves exact values', async () => {
  const resolve = zodResolver(accountFormSchema)
  const options = { fields: {}, shouldUseNativeValidation: false }
  const invalid = await resolve(
    { ...fields, title: ' ', expiry: '2026-01-01', value: '-1' },
    undefined,
    options,
  )
  assert.deepEqual(Object.keys(invalid.errors).sort(), [
    'expiry',
    'title',
    'value',
  ])
  const valid = await resolve(fields, undefined, options)
  assert.deepEqual(valid.values, values)
  assert.equal(values.value, fields.value)
  assert.deepEqual(values.tags, ['Legal'])
  assert.deepEqual(accountFormSchema.parse(contractDefaults(record)), values)
})

test('a lost creation response survives reopening and retries the original intent', async (t) => {
  const entries = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'sessionStorage'))
  const sent: string[] = []
  const api = createApiClient('http://localhost:4001', async (url, init) => {
    assert.equal(
      String(url),
      'http://localhost:4001/organizations/' +
        scope.organizationId +
        '/contracts',
    )
    assert.equal(init?.credentials, 'include')
    assert.equal(new Headers(init?.headers).get('X-Pactly-CSRF'), '1')
    sent.push(String(init?.body))
    if (sent.length === 1) throw new Error('Response lost')
    return Response.json({ contract: record })
  })
  const request: AccountRequest = (run) => run(api)
  const create = () =>
    saveContract(request, scope.organizationId, 'intent', {
      type: 'create',
      values,
    })
  await assert.rejects(create(), ApiError)
  assert.ok(pendingCreation('intent')?.requestId)
  await assert.rejects(
    saveContract(request, scope.organizationId, 'intent', {
      type: 'create',
      values: { ...values, title: 'Different intent' },
    }),
    /original creation request/,
  )
  assert.equal(pendingCreation('another-account'), undefined)
  assert.equal((await create()).id, record.id)
  assert.equal(sent.length, 2)
  assert.equal(sent[0], sent[1])
  assert.equal(pendingCreation('intent'), undefined)
})

test('stale edits and deletes preserve the observed version without retry', async () => {
  const attempts: string[] = []
  const api = createApiClient('http://localhost:4001', async (_, init) => {
    attempts.push(String(init?.method))
    assert.equal(JSON.parse(String(init?.body)).version, 4)
    return Response.json(
      { error: 'Changed', code: 'contract_version_conflict' },
      { status: 409 },
    )
  })
  const request: AccountRequest = (run) => run(api)
  await assert.rejects(
    saveContract(request, scope.organizationId, 'intent', {
      type: 'edit',
      original: record,
      values,
    }),
    /Changed/,
  )
  await assert.rejects(
    saveContract(request, scope.organizationId, 'intent', {
      type: 'delete',
      original: record,
    }),
    /Changed/,
  )
  assert.deepEqual(attempts, ['PATCH', 'DELETE'])
})

test('mutation refreshes only the affected workspace and clearing a session drops all private data', async () => {
  const client = createAccountQueryClient()
  const keys = contractKeys(scope)
  const other = contractKeys({ ...scope, organizationId: randomUUID() })
  const account = contractKeys({
    ...scope,
    userId: randomUUID(),
    revision: randomUUID(),
  })
  const revision = contractKeys({ ...scope, revision: randomUUID() })
  for (const group of [keys, other, account, revision]) {
    client.setQueryData(group.list(query), [record])
    client.setQueryData(group.tags, ['Legal'])
  }
  await refreshContracts(client, scope, record.id, record)
  assert.equal(client.getQueryState(keys.list(query))?.isInvalidated, true)
  assert.equal(client.getQueryState(keys.tags)?.isInvalidated, true)
  assert.deepEqual(client.getQueryData(keys.detail(record.id)), record)
  for (const group of [other, account, revision])
    assert.equal(client.getQueryState(group.list(query))?.isInvalidated, false)
  await refreshContracts(client, scope, record.id)
  assert.equal(client.getQueryData(keys.detail(record.id)), undefined)
  client.clear()
  assert.equal(client.getQueryCache().getAll().length, 0)
})

test('cancelled queries skip queued list and tag calls and discard late responses', async () => {
  const client = createAccountQueryClient()
  const gate = Promise.withResolvers<void>()
  let calls = 0
  const api = createApiClient('http://localhost:4001', async () => {
    calls++
    await gate.promise
    return Response.json({ tags: ['Legal'] })
  })
  const queued: AccountRequest = async (run) => {
    await gate.promise
    return run(api)
  }
  const direct: AccountRequest = (run) => run(api)
  const reads = Promise.allSettled([
    client.fetchQuery(listOptions(scope, queued, query)),
    client.fetchQuery(tagOptions(scope, queued)),
    client.fetchQuery(
      tagOptions({ ...scope, organizationId: randomUUID() }, direct),
    ),
  ])
  await client.cancelQueries()
  gate.resolve()
  await reads
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 1)
  assert.equal(client.getQueryData(contractKeys(scope).list(query)), undefined)
  assert.equal(client.getQueryData(contractKeys(scope).tags), undefined)
  client.clear()
})
