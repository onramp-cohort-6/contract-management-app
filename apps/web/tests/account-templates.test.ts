import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { MutationObserver, QueryObserver } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  downloadName,
  reloadDraft,
  templateChanges,
  templateDraft,
  templateRow,
} from '../features/templates/account-template'
import {
  templateListKey,
  templateListOptions,
  templateMutation,
  visibleTemplates,
} from '../features/templates/account-queries'
import {
  templateFormSchema,
  templateFileError,
} from '../features/templates/template-form'
import type { AccountRequest } from '../features/auth/session-client'
import { createAccountQueryClient } from '../components/account-query-provider'
import { TemplatesPage } from '../features/templates/components/templates-page'
import { ApiError, createApiClient } from '../lib/api-client'

const tenant = randomUUID()
const scope = {
  userId: randomUUID(),
  revision: randomUUID(),
  organizationId: tenant,
}
const updatedAt = '2026-12-24T10:00:00.123Z'
const summary = {
  id: randomUUID(),
  name: 'Mutual NDA',
  description: null,
  createdById: randomUUID(),
  createdAt: updatedAt,
  updatedAt,
  version: 7,
  latestVersion: {
    id: randomUUID(),
    versionNumber: 2,
    sourceType: 'pdf' as const,
    originalFilename: 'nda.pdf',
    processingStatus: 'pending' as const,
    createdById: randomUUID(),
    createdAt: updatedAt,
  },
}
const textSummary = {
  ...summary,
  latestVersion: {
    ...summary.latestVersion,
    sourceType: 'text' as const,
    originalFilename: null,
  },
}
const path = `/organizations/${tenant}/templates`

test('template writes send scoped multipart requests and keep the conflict token', async () => {
  const requests: { method?: string; path: string; body: unknown }[] = []
  const api = createApiClient('http://localhost:4001', async (url, request) => {
    const headers = new Headers(request?.headers)
    assert.equal(request?.credentials, 'include')
    assert.equal(headers.get('X-Pactly-CSRF'), '1')
    // The browser must add the multipart boundary itself.
    assert.equal(
      headers.get('Content-Type'),
      request?.method === 'DELETE' ? 'application/json' : null,
    )
    requests.push({
      method: request?.method,
      path: new URL(String(url)).pathname,
      body:
        request?.body instanceof FormData
          ? Object.fromEntries(request.body)
          : request?.body,
    })
    return request?.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : Response.json({ template: summary })
  })
  const file = new File(['%PDF-1.4'], 'nda.pdf', { type: 'application/pdf' })
  await api.createTemplate(tenant, {
    name: ' Text ',
    description: '',
    contentText: 'Terms',
  })
  await api.createTemplate(tenant, { name: 'PDF', description: 'x', file })
  await api.updateTemplate(tenant, summary.id, {
    name: 'Renamed',
    description: '',
    version: summary.version,
  })
  await api.deleteTemplate(tenant, summary.id, summary.version)
  assert.deepEqual(requests, [
    {
      method: 'POST',
      path,
      body: {
        sourceType: 'text',
        name: 'Text',
        description: '',
        contentText: 'Terms',
      },
    },
    {
      method: 'POST',
      path,
      body: { sourceType: 'pdf', name: 'PDF', description: 'x', file },
    },
    {
      method: 'PATCH',
      path: `${path}/${summary.id}`,
      body: { name: 'Renamed', description: '', version: '7' },
    },
    {
      method: 'DELETE',
      path: `${path}/${summary.id}`,
      body: JSON.stringify({ version: 7 }),
    },
  ])
  assert.throws(
    () => api.template(tenant, '../members'),
    /This link or record is invalid/,
  )
})

test('template downloads return the file and report API errors', async () => {
  let response = new Response('%PDF-1.4', {
    headers: { 'Content-Type': 'application/pdf' },
  })
  const { versionId } = templateRow(summary)
  assert.equal(versionId, summary.latestVersion.id)
  const api = createApiClient('http://localhost:4001', async (url) => {
    const { pathname, search } = new URL(String(url))
    assert.equal(pathname, `${path}/${summary.id}/download`)
    assert.equal(search, `?versionId=${versionId}`)
    return response
  })
  const file = await api.downloadTemplate(tenant, summary.id, versionId)
  assert.equal(file.type, 'application/pdf')
  assert.equal(await file.text(), '%PDF-1.4')

  response = Response.json({ error: 'Template not found' }, { status: 404 })
  await assert.rejects(
    api.downloadTemplate(tenant, summary.id, versionId),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 404 &&
      error.message === 'Template not found',
  )
})

test('saving sends document content only when it changed', () => {
  const original = templateDraft({
    template: textSummary,
    contentText: 'Original',
  })
  assert.equal(original.updated, updatedAt)
  assert.equal(original.version, 7)
  const details = { name: 'Renamed', description: '' }
  const renamed = { ...original, name: 'Renamed' }
  assert.deepEqual(templateChanges(renamed, undefined, original), details)
  assert.deepEqual(
    templateChanges({ ...renamed, text: 'Revised' }, undefined, original),
    { ...details, contentText: 'Revised' },
  )
  // A selected PDF wins over text because a version holds only one of them.
  const file = new File(['%PDF-'], 'new.pdf')
  assert.deepEqual(
    templateChanges({ ...renamed, text: 'Revised' }, file, original),
    { ...details, file },
  )
  // Editing the details of a PDF template leaves its document alone.
  const pdf = templateDraft({ template: summary, contentText: null })
  assert.equal(pdf.documentKey, summary.latestVersion.id)
  assert.deepEqual(
    templateChanges({ ...pdf, name: 'Renamed' }, undefined, pdf),
    {
      name: 'Renamed',
      description: '',
    },
  )
})

function queryFixture(t: TestContext) {
  const client = createAccountQueryClient()
  const calls: string[] = []
  let respond = (method: string): Response =>
    method === 'DELETE'
      ? new Response(null, { status: 204 })
      : Response.json({ templates: [summary] })
  const api = createApiClient('http://localhost:4001', async (url, init) => {
    assert.ok(new URL(String(url)).pathname.startsWith(path))
    calls.push(String(init?.method))
    return respond(String(init?.method))
  })
  const request: AccountRequest = (run) => run(api)
  const list = new QueryObserver(client, templateListOptions(scope, request))
  t.after(list.subscribe(() => {}))
  t.after(() => client.clear())
  return {
    client,
    calls,
    list,
    mutation: new MutationObserver(
      client,
      templateMutation(scope, request, client),
    ),
    idle: async () => {
      while (client.isFetching()) await setTimeout(1)
    },
    respondWith: (next: typeof respond) => {
      respond = next
    },
  }
}

test('a temporary refresh failure keeps the loaded library and any open draft', async (t) => {
  const { list, idle, respondWith } = queryFixture(t)
  await idle()
  assert.deepEqual(visibleTemplates(list.getCurrentResult()), [summary])
  for (const status of [429, 500, undefined]) {
    respondWith(() => {
      if (!status) throw new TypeError('Offline')
      return Response.json({ error: 'Unavailable' }, { status })
    })
    const failed = await list.refetch()
    assert.ok(failed.error)
    assert.deepEqual(visibleTemplates(failed), [summary])
  }
  // Losing access must not leave the organization's templates on screen.
  for (const status of [401, 403, 404]) {
    respondWith(() => Response.json({ error: 'No access' }, { status }))
    assert.equal(visibleTemplates(await list.refetch()), undefined)
  }
})

test('saved templates appear in the library even when its refresh fails', async (t) => {
  const { client, list, mutation, calls, idle, respondWith } = queryFixture(t)
  await idle()
  const other = templateListKey({ ...scope, organizationId: randomUUID() })
  client.setQueryData(other, [summary])
  const renamed = { ...summary, name: 'Renamed', version: 8 }
  const added = { ...textSummary, id: randomUUID(), name: 'Added' }
  respondWith((method) =>
    method === 'GET'
      ? Response.json({ error: 'Unavailable' }, { status: 500 })
      : Response.json({ template: method === 'POST' ? added : renamed }),
  )
  await mutation.mutate({
    type: 'edit',
    id: summary.id,
    version: summary.version,
    changes: { name: 'Renamed', description: '' },
  })
  await idle()
  assert.deepEqual(calls, ['GET', 'PATCH', 'GET'])
  assert.ok(list.getCurrentResult().error)
  assert.deepEqual(visibleTemplates(list.getCurrentResult()), [renamed])

  await mutation.mutate({
    type: 'create',
    changes: { name: 'Added', description: '', contentText: 'Terms' },
  })
  await idle()
  assert.ok(list.getCurrentResult().error)
  assert.deepEqual(visibleTemplates(list.getCurrentResult()), [added, renamed])
  assert.deepEqual(client.getQueryData(other), [summary])
})

test('an open draft is replaced only after the latest version loads', async () => {
  const detail = {
    template: { ...textSummary, version: 8 },
    contentText: 'Latest',
  }
  const replaced: unknown[] = []
  const reload = (load: () => Promise<typeof detail>, current = true) =>
    reloadDraft(
      load,
      () => current,
      (draft) => replaced.push(draft),
    )
  const offline = new ApiError('Offline')
  // The dialog keeps the draft and reports this error.
  await assert.rejects(
    reload(() => Promise.reject(offline)),
    offline,
  )
  assert.deepEqual(replaced, [])
  // A closed dialog must not reopen.
  await reload(async () => detail, false)
  assert.deepEqual(replaced, [])
  await reload(async () => detail)
  assert.deepEqual(replaced, [templateDraft(detail)])
})

test('a stale edit keeps its reviewed version when the list refreshes', async (t) => {
  const { mutation, list, calls, idle, respondWith } = queryFixture(t)
  await idle()
  const newer = { ...summary, version: 8 }
  const draft = templateDraft({ template: summary, contentText: null })
  respondWith((method) =>
    method === 'PATCH'
      ? Response.json(
          { error: 'Reload', code: 'template_version_conflict' },
          { status: 409 },
        )
      : Response.json({ templates: [newer] }),
  )
  await assert.rejects(
    mutation.mutate({
      type: 'edit',
      id: draft.id,
      version: draft.version,
      changes: { name: 'Unsaved', description: '' },
    }),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 409 &&
      error.code === 'template_version_conflict',
  )
  await idle()
  assert.deepEqual(calls, ['GET', 'PATCH', 'GET'])
  assert.deepEqual(visibleTemplates(list.getCurrentResult()), [newer])
  assert.equal(draft.version, 7)
})

test('a failed write is sent once and refreshes the list', async (t) => {
  const { mutation, calls, idle, respondWith } = queryFixture(t)
  await idle()
  respondWith((method) => {
    if (method === 'POST') throw new TypeError('Offline')
    return Response.json({ templates: [summary] })
  })
  await assert.rejects(
    mutation.mutate({
      type: 'create',
      changes: { name: 'NDA', description: '', contentText: 'Terms' },
    }),
    /could not be reached/,
  )
  await idle()
  assert.deepEqual(calls, ['GET', 'POST', 'GET'])
})

test('a deleted template stays hidden when the list refresh fails', async (t) => {
  const { client, list, mutation, idle, respondWith } = queryFixture(t)
  await idle()
  const other = templateListKey({ ...scope, organizationId: randomUUID() })
  client.setQueryData(other, [summary])
  respondWith((method) =>
    method === 'DELETE'
      ? new Response(null, { status: 204 })
      : Response.json({ error: 'Unavailable' }, { status: 500 }),
  )
  await mutation.mutate({
    type: 'delete',
    id: summary.id,
    version: summary.version,
  })
  await idle()
  assert.deepEqual(visibleTemplates(list.getCurrentResult()), [])
  assert.deepEqual(client.getQueryData(other), [summary])
  assert.equal(client.getQueryState(other)?.isInvalidated, false)
})

test('download names follow the type the API returned', () => {
  const row = templateRow(summary)
  assert.equal(downloadName(row, 'application/pdf'), 'nda.pdf')
  assert.equal(downloadName(row, 'text/plain;charset=utf-8'), 'Mutual NDA.txt')
  assert.equal(
    downloadName(templateRow(textSummary), 'application/pdf'),
    'Mutual NDA.pdf',
  )
  assert.equal(
    downloadName({ name: 'NDA', fileName: 'a/b.html' }, 'application/pdf'),
    'a-b.html.pdf',
  )
})

test('the shared library searches rows, respects roles and offers comparison only when connected', () => {
  const noop = () => {}
  const render = (
    props: { canEdit?: boolean; search?: string; onCompare?: () => void } = {},
  ) =>
    renderToStaticMarkup(
      createElement(TemplatesPage, {
        templates: [
          templateRow(summary),
          templateRow({ ...textSummary, id: randomUUID(), name: 'Services' }),
        ],
        canEdit: true,
        owner: false,
        search: '',
        onSearch: noop,
        onAdd: noop,
        onView: noop,
        onEdit: noop,
        onDownload: noop,
        onDelete: noop,
        ...props,
      }),
    )
  const account = render()
  assert.match(account, /PDF document/)
  assert.match(account, /Reference text/)
  assert.match(account, /Add template/)
  assert.match(account, /not available in account workspaces yet/)
  assert.match(render({ onCompare: noop }), /Compare against your standard/)
  assert.doesNotMatch(render({ canEdit: false }), /Add template/)
  const found = render({ search: 'nda' })
  assert.match(found, /Mutual NDA/)
  assert.doesNotMatch(found, /Services/)
})

test('the account form accepts retained PDFs and validates new text and metadata', () => {
  const create = templateFormSchema(true, false)
  const editPdf = templateFormSchema(true, true)
  const values = { name: ' NDA ', description: ' Terms ', text: '  ' }
  assert.equal(create.safeParse(values).success, false)
  assert.deepEqual(editPdf.parse(values), {
    name: 'NDA',
    description: 'Terms',
    text: '',
  })
  for (const invalid of [
    { name: ' ' },
    { name: 'x'.repeat(251) },
    { description: 'x'.repeat(2001) },
    { text: 'x'.repeat(200001) },
    { text: 'invalid\0text' },
  ]) {
    assert.equal(editPdf.safeParse({ ...values, ...invalid }).success, false)
  }
  const replacement = editPdf.parse({ ...values, text: ' New terms ' })
  assert.equal(replacement.text, 'New terms')
  assert.equal(
    create.safeParse({ ...values, text: 'x'.repeat(200000) }).success,
    true,
  )
})

test('a selected PDF takes precedence without losing text on removal or in demo mode', () => {
  const file = new File(['%PDF-1.4'], 'nda.pdf', { type: 'application/pdf' })
  const values = { name: 'NDA', description: '', text: 'Terms', file }
  const account = templateFormSchema(true, false)
  const selected = account.parse(values)
  assert.equal(selected.file, file)
  assert.deepEqual(
    templateChanges(
      {
        ...templateDraft({ template: textSummary, contentText: 'Old' }),
        ...selected,
      },
      selected.file,
    ),
    { name: values.name, description: values.description, file },
  )
  assert.equal(account.parse({ ...selected, file: undefined }).text, 'Terms')
  assert.equal(templateFormSchema(false, false).parse(values).text, 'Terms')
  assert.equal(
    account.safeParse({ ...values, text: 'x'.repeat(200001) }).success,
    true,
  )
})

test('native PDF checks reject invalid files and apply the filename limit only to accounts', () => {
  const pdf = new File(['%PDF-1.4'], 'nda.PDF', { type: 'application/pdf' })
  assert.equal(templateFileError(pdf, true), '')
  assert.ok(templateFileError(new File([], 'empty.pdf'), false))
  assert.ok(templateFileError(new File(['text'], 'nda.txt'), true))
  const longName = new File(['PDF'], 'x'.repeat(252) + '.pdf')
  assert.ok(templateFileError(longName, true))
  assert.equal(templateFileError(longName, false), '')
})
