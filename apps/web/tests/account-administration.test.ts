import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createApiClient } from '../lib/api-client'
import { MembersPanel } from '../features/members/components/members-panel'
import { findMatchingInvitation } from '../features/members/invitation-attempt'
import { organizationChanges } from '../features/settings/organization-draft'

test('the first invitation replaces the empty state while keeping the sole Invite member button above the tabs', () => {
  const noop = () => {}
  const render = (
    invitations: Parameters<typeof MembersPanel>[0]['invitations'],
    loadingInvitations = false,
  ) =>
    renderToStaticMarkup(
      createElement(MembersPanel, {
        members: [],
        invitations,
        loadingInvitations,
        owner: true,
        tab: 'Invitations',
        setTab: noop,
        onInvite: noop,
        onRemove: noop,
        onRoleChange: noop,
        onRevoke: noop,
      }),
    )

  const loading = render([], true)
  assert.match(loading, /Loading invitations/)
  assert.doesNotMatch(loading, /No invitations yet/)
  const empty = render([])
  const populated = render([
    {
      id: 'first-invitation',
      email: 'recipient@example.test',
      role: 'Viewer',
      status: 'Pending',
      expiry: '2027-01-08',
    },
  ])

  assert.match(empty, /No invitations yet/)
  assert.match(populated, /recipient@example\.test/)
  assert.doesNotMatch(populated, /No invitations yet/)
  for (const markup of [empty, populated]) {
    assert.match(
      markup,
      /<button[^>]*>(?:(?!<\/button>)[\s\S])*Invite member<\/button>[\s\S]*role="tablist"/,
    )
    assert.equal(markup.match(/Invite member/g)?.length, 1)
  }
})

test('tenant operations use the scoped paths, shared validation and credentialed CSRF writes', async () => {
  const tenant = randomUUID()
  const member = randomUUID()
  const invite = randomUUID()
  const requests: { path: string; method?: string; body?: BodyInit | null }[] =
    []
  const api = createApiClient('http://localhost:4001', async (url, request) => {
    assert.equal(request?.credentials, 'include')
    if (request.method !== 'GET')
      assert.equal(new Headers(request.headers).get('X-Pactly-CSRF'), '1')
    const path = new URL(String(url)).pathname
    requests.push({ path, method: request.method, body: request.body })
    return request.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : Response.json({ members: [] })
  })
  await api.members(tenant)
  await api.removeMember(tenant, member)
  await api.revokeInvitation(tenant, invite)
  await assert.rejects(
    api.updateOrganization(tenant, { name: '  Renamed  ', description: null }),
    /unexpected response/,
  )
  assert.throws(
    () => api.removeMember(tenant, '../members'),
    /This link or record is invalid/,
  )
  assert.deepEqual(requests, [
    {
      path: `/organizations/${tenant}/members`,
      method: 'GET',
      body: undefined,
    },
    {
      path: `/organizations/${tenant}/members/${member}`,
      method: 'DELETE',
      body: undefined,
    },
    {
      path: `/organizations/${tenant}/invitations/${invite}`,
      method: 'DELETE',
      body: undefined,
    },
    {
      path: `/organizations/${tenant}`,
      method: 'PATCH',
      body: JSON.stringify({ name: 'Renamed', description: null }),
    },
  ])
})

test('invitation recovery distinguishes new records from prior history and other roles or recipients', () => {
  const record = {
    id: randomUUID(),
    email: 'recipient@example.test',
    role: 'viewer' as const,
    status: 'revoked' as const,
    invitedById: randomUUID(),
    createdAt: '2027-01-01T00:00:00.000Z',
    expiresAt: '2027-01-08T00:00:00.000Z',
    acceptedAt: null,
    revokedAt: '2027-01-02T00:00:00.000Z',
  }
  const attempt = {
    email: record.email,
    role: record.role,
    previousIds: [record.id],
  }
  const other = { ...record, id: randomUUID(), invitedById: randomUUID() }
  assert.equal(
    findMatchingInvitation(attempt, [
      record,
      { ...other, email: 'other@example.test' },
      { ...other, role: 'owner' },
    ]),
    undefined,
  )
  assert.equal(findMatchingInvitation(attempt, [record, other]), other)
})

test('settings patches preserve concurrent changes to untouched fields and allow clearing the description', async () => {
  const id = randomUUID()
  let saved = {
    id,
    name: 'Original',
    description: 'Original description',
    role: 'owner' as const,
  }
  const draft = { name: 'Renamed' }
  const api = createApiClient(
    'http://localhost:4001',
    async (_url, request) => {
      assert.deepEqual(JSON.parse(String(request?.body)), { name: 'Renamed' })
      saved = { ...saved, name: 'Renamed' }
      return Response.json({ organization: saved })
    },
  )
  const changes = organizationChanges(saved, draft)
  saved.description = 'Concurrent description'
  assert.deepEqual(organizationChanges(saved, draft), changes)
  const result = await api.updateOrganization(id, changes)
  assert.equal(result.organization.description, 'Concurrent description')
  assert.deepEqual(organizationChanges(saved, { description: '' }), {
    description: '',
  })
  assert.deepEqual(organizationChanges(saved, { name: 'Renamed' }), {})
})

test('invitation redemption sends only proof and credentials appropriate to each flow', async () => {
  const token = 'a'.repeat(64)
  const organizationId = randomUUID()
  const user = {
    id: randomUUID(),
    email: 'recipient@example.test',
    name: 'New Member',
  }
  const api = createApiClient('http://localhost:4001', async (url, request) => {
    const existing = String(url).endsWith('/accept')
    assert.deepEqual(
      JSON.parse(String(request?.body)),
      existing
        ? { token }
        : { token, name: user.name, password: 'a new account password' },
    )
    return Response.json({
      organizationId,
      role: 'viewer',
      ...(existing ? {} : { user }),
    })
  })
  assert.equal(
    (await api.acceptInvitation({ token })).organizationId,
    organizationId,
  )
  assert.equal(
    (
      await api.registerFromInvitation({
        token,
        name: user.name,
        password: 'a new account password',
      })
    ).user.email,
    user.email,
  )
  assert.throws(
    () => api.acceptInvitation({ token, role: 'owner' }),
    /unsupported fields/,
  )
})
