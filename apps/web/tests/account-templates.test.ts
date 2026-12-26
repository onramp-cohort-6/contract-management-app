import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { MutationObserver, QueryObserver } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  downloadName,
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
    assert.equal(headers.get('Content-Type'), null)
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
    expectedUpdatedAt: updatedAt,
  })
  await api.deleteTemplate(tenant, summary.id)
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
      body: { name: 'Renamed', description: '', expectedUpdatedAt: updatedAt },
    },
    { method: 'DELETE', path: `${path}/${summary.id}`, body: undefined },
  ])
  assert.throws(() => api.template(tenant, '../members'), /Invalid UUID/)
})

test('template downloads return the file and report API errors', async () => {
  let response = new Response('%PDF-1.4', {
    headers: { 'Content-Type': 'application/pdf' },
  })
  const api = createApiClient('http://localhost:4001', async (url) => {
    assert.equal(
      new URL(String(url)).pathname,
      `${path}/${summary.id}/download`,
    )
    return response
  })
  const file = await api.downloadTemplate(tenant, summary.id)
  assert.equal(file.type, 'application/pdf')
  assert.equal(await file.text(), '%PDF-1.4')

  response = Response.json({ error: 'Template not found' }, { status: 404 })
  await assert.rejects(
    api.downloadTemplate(tenant, summary.id),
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

test('a write is confirmed even when only the list refresh fails', async (t) => {
  const { list, mutation, calls, idle, respondWith } = queryFixture(t)
  await idle()
  respondWith((method) =>
    method === 'GET'
      ? Response.json({ error: 'Unavailable' }, { status: 500 })
      : Response.json({ template: summary }),
  )
  await mutation.mutate({
    type: 'edit',
    id: summary.id,
    expectedUpdatedAt: updatedAt,
    changes: { name: 'Renamed', description: '' },
  })
  await idle()
  assert.deepEqual(calls, ['GET', 'PATCH', 'GET'])
  assert.ok(list.getCurrentResult().error)
  assert.deepEqual(visibleTemplates(list.getCurrentResult()), [summary])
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
  await mutation.mutate({ type: 'delete', id: summary.id })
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
