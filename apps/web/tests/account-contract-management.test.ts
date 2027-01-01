import { maxContractRequestBytes } from '@pactly/contracts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import type { CreateContractIntent } from '@pactly/contracts'
import { zodResolver } from '@hookform/resolvers/zod'
import { getSchema } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { sinkListItem } from '@tiptap/pm/schema-list'
import { agreementStructure } from '../features/contracts/agreement-structure'
import {
  formatAccountTags,
  parseAccountTags,
} from '../features/contracts/account-tags'
import { createAccountQueryClient } from '../components/account-query-provider'
import {
  accountFormSchema,
  contractDefaults,
  rebaseContractDraft,
  needsPdfChoice,
} from '../features/contracts/account-form'
import {
  changeFailureMessage,
  pendingCreation,
  restoreExpiredUpload,
  saveContract,
} from '../features/contracts/account-mutations'
import {
  documentOptions,
  contractKeys,
  listOptions,
  loadContractForEdit,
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

function storage(t: TestContext) {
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
  return entries
}

// Control characters take six bytes each in JSON.
const longDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: '\u0004'.repeat(51_100) }],
    },
  ],
}

test('creation checks UTF-8 JSON bytes including the request ID before reserving an intent', async (t) => {
  const entries = storage(t)
  const sent: string[] = []
  const api = createApiClient('http://localhost:4001', async (_, init) => {
    sent.push(String(init?.body))
    return Response.json({ contract: record })
  })
  const create = (notes: string) =>
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'create',
      values: accountFormSchema.parse({
        ...fields,
        payment: '\u0001'.repeat(5000),
        renewal: '\u0002'.repeat(5000),
        document: longDocument,
        notes,
      }),
    })
  const limit = maxContractRequestBytes
  const prefix = '€'.repeat(1500) + '"'.repeat(800) + '\u0003'.repeat(5800)
  const payload = accountFormSchema.parse({
    ...fields,
    payment: '\u0001'.repeat(5000),
    renewal: '\u0002'.repeat(5000),
    document: longDocument,
    notes: prefix,
  })
  const padding =
    limit -
    Buffer.byteLength(JSON.stringify({ ...payload, requestId: randomUUID() }))
  const notes = prefix + 'x'.repeat(padding)
  await assert.rejects(create(notes + 'x'), /400 KB.*Shorten/)
  assert.equal(entries.size, 0)
  assert.equal(sent.length, 0)
  await create(notes)
  assert.equal(Buffer.byteLength(sent[0]), limit)
  assert.equal(entries.size, 0)
})

test('a 413 on retry preserves an uncertain creation and its original ID', async (t) => {
  const entries = storage(t)
  const api = createApiClient('http://localhost:4001', async () =>
    Response.json({ error: 'Invalid request' }, { status: 413 }),
  )
  const pending = { ...values, requestId: randomUUID() }
  entries.set('intent', JSON.stringify(pending))
  await assert.rejects(
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'create',
      values,
      pending,
    }),
    (error) => error instanceof ApiError && error.status === 413,
  )
  assert.deepEqual(pendingCreation('intent'), pending)
})

test('a lost creation response survives reopening and retries the original intent', async (t) => {
  storage(t)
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
  const create = (pending?: CreateContractIntent) =>
    saveContract(request, scope.organizationId, 'intent', {
      type: 'create',
      values,
      pending,
    })
  await assert.rejects(create(), ApiError)
  const pending = pendingCreation('intent')
  assert.ok(pending)
  await assert.rejects(
    saveContract(request, scope.organizationId, 'intent', {
      type: 'create',
      pending,
      values: { ...values, title: 'Different intent' },
    }),
    /original creation request/,
  )
  assert.equal(pendingCreation('another-account'), undefined)
  assert.equal((await create(pending)).id, record.id)
  assert.equal(sent.length, 2)
  assert.equal(sent[0], sent[1])
  assert.equal(pendingCreation('intent'), undefined)
})

test('a retry form keeps its displayed ID after storage clears and cannot replace another intent', async (t) => {
  const entries = storage(t)
  const pending = { ...values, requestId: randomUUID() }
  const sent: string[] = []
  const api = createApiClient('http://localhost:4001', async (_, init) => {
    sent.push(JSON.parse(String(init?.body)).requestId)
    return Response.json({ contract: record })
  })
  const retry = () =>
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'create',
      pending,
      values,
    })
  await retry()
  assert.deepEqual(sent, [pending.requestId])
  const newer = { ...pending, requestId: randomUUID() }
  entries.set('intent', JSON.stringify(newer))
  await assert.rejects(retry(), /original creation request/)
  assert.deepEqual(pendingCreation('intent'), newer)
  assert.deepEqual(sent, [pending.requestId])
  entries.set('intent', '{')
  await assert.rejects(retry(), /could not be read/)
  assert.equal(entries.get('intent'), '{')
  assert.deepEqual(sent, [pending.requestId])
})

test('overlapping responses only clear their own readable creation intent', async (t) => {
  const entries = storage(t)
  for (const outcome of [
    'success',
    'contract_creation_conflict',
    'contract_creation_unavailable',
    'unreadable',
  ] as const) {
    const gate = Promise.withResolvers<Response>()
    const first = Promise.withResolvers<Response>()
    const sent: string[] = []
    const api = createApiClient('http://localhost:4001', async (_, init) => {
      sent.push(JSON.parse(String(init?.body)).requestId)
      return sent.length === 1 ? first.promise : gate.promise
    })
    const request: AccountRequest = (run) => run(api)
    const originalSave = saveContract(request, scope.organizationId, 'intent', {
      type: 'create',
      values,
    })
    const original = pendingCreation('intent')
    assert.ok(original)
    const retry = saveContract(request, scope.organizationId, 'intent', {
      type: 'create',
      values,
      pending: original,
    })
    assert.deepEqual(sent, [original.requestId, original.requestId])
    assert.deepEqual(pendingCreation('intent'), original)
    first.resolve(Response.json({ contract: record }))
    await originalSave
    assert.equal(pendingCreation('intent'), undefined)
    const newer =
      outcome === 'unreadable'
        ? '{'
        : JSON.stringify({ ...original, requestId: randomUUID() })
    entries.set('intent', newer)
    if (outcome === 'success' || outcome === 'unreadable') {
      gate.resolve(Response.json({ contract: record }))
      assert.equal((await retry).id, record.id)
    } else {
      gate.resolve(
        Response.json(
          { error: 'Terminal', code: outcome },
          {
            status: outcome === 'contract_creation_conflict' ? 409 : 404,
          },
        ),
      )
      await assert.rejects(retry, /Terminal/)
    }
    assert.equal(entries.get('intent'), newer)
    entries.clear()
  }
})

test('terminal replay errors release a matching intent for the next creation', async (t) => {
  storage(t)
  for (const code of [
    'contract_creation_unavailable',
    'contract_creation_conflict',
  ]) {
    const api = createApiClient('http://localhost:4001', async () =>
      Response.json(
        { error: 'Terminal', code },
        { status: code === 'contract_creation_unavailable' ? 404 : 409 },
      ),
    )
    await assert.rejects(
      saveContract((run) => run(api), scope.organizationId, 'intent', {
        type: 'create',
        values,
      }),
      /Terminal/,
    )
    assert.equal(pendingCreation('intent'), undefined)
  }
})

test('a creation whose PDF expired can be corrected and sent again', async (t) => {
  const entries = storage(t)
  const document = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }],
  }
  const documentUploadId = randomUUID()
  const values = accountFormSchema.parse({
    ...fields,
    document,
    documentUploadId,
  })
  const api = createApiClient('http://localhost:4001', async (_, init) => {
    assert.equal(
      JSON.parse(String(init?.body)).documentUploadId,
      documentUploadId,
    )
    return Response.json(
      { error: 'Upload it again.', code: 'contract_upload_unavailable' },
      { status: 409 },
    )
  })
  await assert.rejects(
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'create',
      values,
    }),
    /Upload it again/,
  )
  assert.equal(entries.size, 0)
  const pending = { ...values, requestId: randomUUID() }
  const change = { type: 'create' as const, values, pending }
  const expired = new ApiError(
    'Upload again',
    409,
    undefined,
    'contract_upload_unavailable',
  )
  const recovered = restoreExpiredUpload(
    change,
    expired,
    pendingCreation('intent'),
  )
  assert.deepEqual(recovered, { ...values, documentUploadId: undefined })
  assert.equal(restoreExpiredUpload(change, expired, pending), undefined)
  assert.equal(
    restoreExpiredUpload(change, new ApiError('Offline'), undefined),
    undefined,
  )
  assert.ok(needsPdfChoice(recovered, undefined, false))
  assert.equal(needsPdfChoice(recovered, undefined, true), false)
  assert.equal(needsPdfChoice(undefined, undefined, false), false)
  const replacement = randomUUID()
  assert.equal(needsPdfChoice(recovered, replacement, false), false)
  const retry = createApiClient('http://localhost:4001', async (_, init) => {
    const body = JSON.parse(String(init?.body))
    assert.notEqual(body.requestId, pending.requestId)
    assert.equal(body.documentUploadId, replacement)
    assert.deepEqual(body.document, document)
    return Response.json({ contract: record })
  })
  await saveContract((run) => run(retry), scope.organizationId, 'intent', {
    type: 'create',
    values: { ...recovered!, documentUploadId: replacement },
  })
  assert.equal(entries.size, 0)
  const textOnly = createApiClient('http://localhost:4001', async (_, init) => {
    const body = JSON.parse(String(init?.body))
    assert.notEqual(body.requestId, pending.requestId)
    assert.equal(body.documentUploadId, undefined)
    assert.deepEqual(body.document, document)
    assert.equal(body.title, values.title)
    return Response.json({ contract: record })
  })
  await saveContract((run) => run(textOnly), scope.organizationId, 'intent', {
    type: 'create',
    values: recovered!,
  })
  assert.equal(entries.size, 0)
})

test('a delayed edit lookup cannot replace a newer creation draft or surface its error', async () => {
  for (const fail of [false, true]) {
    const pending = Promise.withResolvers<typeof record>()
    let current = true
    const edit = loadContractForEdit(pending.promise, () => current)
    current = false
    if (fail) pending.reject(new ApiError('Contract not found', 404))
    else pending.resolve(record)
    assert.equal(await edit, undefined)
  }
  assert.equal(
    await loadContractForEdit(Promise.resolve(record), () => true),
    record,
  )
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

test('a conflicting edit keeps both sides and names the overlap', () => {
  const draft = {
    ...contractDefaults(record),
    title: 'My title',
    notes: 'My notes ',
    payment: 'Net 60 days',
    tags: [...record.tags, ' '],
  }
  const latest = {
    ...record,
    title: 'Their title',
    counterparty: 'Their company',
    paymentTerms: 'Net 60 days',
    version: 5,
  }
  const { saved, kept, overlapping } = rebaseContractDraft(
    record,
    draft,
    latest,
  )
  assert.deepEqual(kept, { title: 'My title', notes: 'My notes ' })
  assert.deepEqual(overlapping, ['Contract title'])
  assert.equal(saved.counterparty, 'Their company')
})

test('rebase keeps the original monetary pair and reports cross-field overlaps', () => {
  const base = { ...record, value: '100', currency: 'USD' }
  const draft = contractDefaults(base)
  for (const [mine, theirs] of [
    [{ value: '200' }, { currency: 'EUR' }],
    [{ currency: 'EUR' }, { value: '200' }],
  ]) {
    const result = rebaseContractDraft(
      base,
      { ...draft, ...mine },
      { ...base, ...theirs },
    )
    assert.deepEqual(result.kept, {
      value: draft.value,
      currency: draft.currency,
      ...mine,
    })
    assert.deepEqual(result.overlapping, ['Contract value', 'Currency'])
  }
  assert.deepEqual(
    rebaseContractDraft(base, draft, { ...base, currency: 'EUR' }).kept,
    {},
  )
})

test('only uncertain edits and deletions warn that they may have been saved', () => {
  for (const status of [undefined, 500])
    for (const type of ['edit', 'delete', 'status'] as const)
      assert.match(
        changeFailureMessage(type, new ApiError('Failed.', status)),
        /may have been saved/,
      )
  assert.equal(
    changeFailureMessage('edit', new ApiError('No access.', 403)),
    'No access.',
  )
  assert.equal(
    changeFailureMessage('create', new ApiError('Failed.')),
    'Failed.',
  )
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

test('editing account tags preserves literal commas and backslashes', () => {
  const tags = ['Legal, US', 'A\\B', 'Quoted "name"']
  const edited = parseAccountTags(formatAccountTags(tags) + ', Renewal')
  assert.deepEqual(accountFormSchema.parse({ ...fields, tags: edited }).tags, [
    ...tags,
    'Renewal',
  ])
  assert.deepEqual(parseAccountTags(formatAccountTags(tags)), tags)
})

test('edit size includes the version and escaped UTF-8 bytes', async () => {
  const payload = accountFormSchema.parse({
    ...fields,
    renewal: '\u0001'.repeat(5000),
    payment: '\u0002'.repeat(5000),
    document: longDocument,
    notes: '\u0003'.repeat(6300) + '\u20ac'.repeat(1000),
  })
  const limit = maxContractRequestBytes
  const padding =
    limit -
    Buffer.byteLength(JSON.stringify({ ...payload, version: record.version }))
  const notes = payload.notes! + 'x'.repeat(padding)
  const sent: string[] = []
  const api = createApiClient('http://localhost:4001', async (_, init) => {
    sent.push(String(init?.body))
    return Response.json({ contract: record })
  })
  const edit = (notes: string) =>
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'edit',
      original: record,
      values: { ...payload, notes },
    })
  await assert.rejects(edit(notes + 'x'), /400 KB/)
  assert.equal(sent.length, 0)
  await edit(notes)
  assert.equal(Buffer.byteLength(sent[0]), limit)
})

test('the rolling expiry query changes at UTC midnight without changing ordinary list keys', () => {
  const request: AccountRequest = async () => assert.fail()
  const before = new Date('2027-03-10T23:59:59Z')
  const after = new Date('2027-03-11T00:00:00Z')
  const rolling = { ...query, status: 'Expiring soon' as const }
  assert.notDeepEqual(
    listOptions(scope, request, rolling, before).queryKey,
    listOptions(scope, request, rolling, after).queryKey,
  )
  assert.deepEqual(
    listOptions(scope, request, query, before).queryKey,
    listOptions(scope, request, query, after).queryKey,
  )
})

test('agreement transactions preserve the draft when a command creates an unsupported list', () => {
  const schema = getSchema([StarterKit])
  const paragraph = (text: string) =>
    schema.node('paragraph', null, schema.text(text))
  const item = (text: string) => schema.node('listItem', null, paragraph(text))
  const list = schema.node('bulletList', null, [
    item('A'),
    item('B'),
    item('C'),
  ])
  const errors: string[] = []
  let state = EditorState.create({
    doc: schema.node('doc', null, list),
    plugins: [agreementStructure((message) => errors.push(message))],
  })
  const indent = (text: string) => {
    state.doc.descendants((node, pos) => {
      if (node.text === text)
        state = state.apply(
          state.tr.setSelection(TextSelection.create(state.doc, pos)),
        )
    })
    sinkListItem(schema.nodes.listItem)(state, (tr) => {
      state = state.apply(tr)
    })
  }
  indent('B')
  indent('C')
  assert.equal(errors.length, 0)
  const valid = state.doc
  indent('C')
  assert.equal(state.doc, valid)
  assert.match(errors[0], /two list levels/)

  const heading = schema.node('heading', { level: 2 }, schema.text('Terms'))
  const invalid = schema.node('orderedList', null, [
    schema.node('listItem', null, [paragraph('A'), heading]),
  ])
  state = state.apply(
    state.tr.replaceWith(0, valid.content.size, invalid).setMeta('paste', true),
  )
  assert.equal(state.doc, valid)
  assert.match(errors[1], /Paste blocked/)
})

test('agreement editing allows empty paragraphs before submission', () => {
  const schema = getSchema([StarterKit])
  const state = EditorState.create({
    schema,
    plugins: [agreementStructure(() => assert.fail('Unexpected rejection'))],
  })
  const empty = schema.node('paragraph')
  const next = state.apply(state.tr.insert(state.doc.content.size, empty))
  assert.equal(next.doc.childCount, 2)
})

test('document creation retries preserve the exact formatting and request ID', async (t) => {
  const entries = storage(t)
  const document = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Terms', marks: [{ type: 'underline' }] },
        ],
      },
    ],
  }
  const values = accountFormSchema.parse({ ...fields, document })
  const sent: string[] = []
  const api = createApiClient('http://localhost:4001', async (_, init) => {
    sent.push(String(init?.body))
    if (sent.length === 1) throw new Error('lost response')
    return Response.json({ contract: record })
  })
  const create = (pending?: CreateContractIntent) =>
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'create',
      values,
      pending,
    })
  await assert.rejects(create(), /could not be reached/)
  const pending = pendingCreation('intent')
  assert.deepEqual(pending?.document, document)
  await create(pending)
  assert.equal(sent[0], sent[1])
  assert.equal(entries.size, 0)
  const large = accountFormSchema.parse({
    ...fields,
    payment: '\u0001'.repeat(5000),
    renewal: '\u0001'.repeat(5000),
    document: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '\u0001'.repeat(60000) }],
        },
      ],
    },
  })
  await assert.rejects(
    saveContract((run) => run(api), scope.organizationId, 'intent', {
      type: 'create',
      values: large,
    }),
    /400 KB/,
  )
  assert.equal(entries.size, 0)
  t.mock.method(sessionStorage, 'setItem', () => {
    throw new Error('quota')
  })
  await assert.rejects(create(), /browser storage/)
  assert.equal(sent.length, 2)
})

test('document queries are scoped and invalidated on edits and removed on deletion', async (t) => {
  const client = createAccountQueryClient()
  t.after(() => client.clear())
  const api = createApiClient('http://localhost:4001', async (url) => {
    assert.equal(
      new URL(String(url)).pathname,
      '/organizations/' +
        scope.organizationId +
        '/contracts/' +
        record.id +
        '/document',
    )
    return Response.json({ contractVersion: record.version, document: null })
  })
  const options = documentOptions(scope, (run) => run(api), record.id)
  await client.fetchQuery(options)
  const other = contractKeys({
    ...scope,
    organizationId: randomUUID(),
  }).document(record.id)
  client.setQueryData(other, { contractVersion: 1, document: null })
  await refreshContracts(client, scope, record.id, record)
  assert.equal(client.getQueryState(options.queryKey)?.isInvalidated, true)
  assert.equal(client.getQueryState(other)?.isInvalidated, false)
  await refreshContracts(client, scope, record.id)
  assert.equal(client.getQueryData(options.queryKey), undefined)
})
