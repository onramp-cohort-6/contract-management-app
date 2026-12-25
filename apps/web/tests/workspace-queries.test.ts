import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { OrganizationSummary } from '@pactly/contracts'
import { test, type TestContext } from 'node:test'
import { MutationObserver, QueryObserver } from '@tanstack/react-query'
import { createAccountQueryClient } from '../components/account-query-provider'
import { ApiError, createApiClient } from '../lib/api-client'
import type { AccountRequest } from '../features/auth/session-client'
import {
  freshData,
  memberKeys,
  memberMutation,
  rosterOptions,
  invitationOptions,
} from '../features/members/member-queries'
import { organizationSettingsMutation } from '../features/settings/organization-settings'
import { organizationChanges } from '../features/settings/organization-draft'

const scope = {
  userId: randomUUID(),
  revision: randomUUID(),
  organizationId: randomUUID(),
}
const id = randomUUID()
const input = { email: 'invite@example.test', role: 'editor' as const }

function fixture(t: TestContext) {
  const client = createAccountQueryClient()
  const calls: string[] = []
  const reconciled: boolean[] = []
  let active = true
  let sameAccount = true
  const api = createApiClient('http://localhost:4001', async (url, init) => {
    const path = new URL(String(url)).pathname
    assert.ok(path.startsWith('/organizations/' + scope.organizationId))
    calls.push(init?.method + ' ' + path.split('/')[3])
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (path.endsWith('/members')) return Response.json({ members: [] })
    return Response.json({ invitations: [] })
  })
  const request: AccountRequest = (run) => run(api)
  const mutation = new MutationObserver(
    client,
    memberMutation(
      scope,
      request,
      client,
      () => active,
      () => sameAccount,
      async (loading = false) => {
        reconciled.push(loading)
      },
    ),
  )
  t.after(() => client.clear())
  return {
    client,
    api,
    request,
    mutation,
    calls,
    reconciled,
    replaceAccount: () => {
      sameAccount = false
    },
    leave: () => {
      active = false
      client.clear()
    },
  }
}

test('administrative writes refresh only affected lists in the current scope', async (t) => {
  const { client, request, mutation, calls, api } = fixture(t)
  const roster = rosterOptions(scope, request)
  const issued = invitationOptions(scope, request, true)
  t.after(new QueryObserver(client, roster).subscribe(() => {}))
  t.after(new QueryObserver(client, issued).subscribe(() => {}))
  await Promise.all([client.fetchQuery(roster), client.fetchQuery(issued)])
  assert.deepEqual(calls.splice(0), ['GET members', 'GET invitations'])
  const other = memberKeys({ ...scope, organizationId: randomUUID() })
  client.setQueryData(other.roster, [])
  await mutation.mutate({ type: 'remove', id, self: false })
  assert.deepEqual(calls.splice(0), [
    'DELETE members',
    'GET members',
    'GET invitations',
  ])
  const change = t.mock.method(api, 'changeMemberRole', async () => {
    throw new Error('lost response')
  })
  await assert.rejects(
    mutation.mutate({ type: 'role', id, role: 'editor', self: false }),
    /lost/,
  )
  assert.equal(change.mock.callCount(), 1)
  assert.deepEqual(calls.splice(0), ['GET members', 'GET invitations'])
  await mutation.mutate({ type: 'revoke', id })
  assert.deepEqual(calls.splice(0), ['DELETE invitations', 'GET invitations'])
  assert.equal(client.getQueryState(other.roster)?.isInvalidated, false)
})

test('non-owners never fetch invitations and account, revision and tenant use distinct keys', async (t) => {
  const { client, request, calls } = fixture(t)
  const observer = new QueryObserver(
    client,
    invitationOptions(scope, request, false),
  )
  t.after(observer.subscribe(() => {}))
  await client.fetchQuery(rosterOptions(scope, request))
  assert.deepEqual(calls, ['GET members'])
  for (const field of ['revision', 'organizationId', 'userId'] as const) {
    const keys = memberKeys({ ...scope, [field]: randomUUID() })
    assert.equal(client.getQueryData(keys.roster), undefined)
    assert.notDeepEqual(keys.invitations, memberKeys(scope).invitations)
  }
})

test('self-demotion and removal purge scoped data before reconciling; a last-owner rejection keeps access', async (t) => {
  for (const type of ['role', 'remove'] as const) {
    const { client, mutation, api, reconciled, calls } = fixture(t)
    client.setQueryData(memberKeys(scope).invitations, [])
    if (type === 'role') {
      const member = {
        id,
        role: 'editor' as const,
        joinedAt: new Date().toISOString(),
        user: { id: scope.userId, email: input.email, name: 'User' },
      }
      t.mock.method(api, 'changeMemberRole', async () => ({ member }))
      await mutation.mutate({ type, id, role: 'editor', self: true })
    } else await mutation.mutate({ type, id, self: true })
    assert.deepEqual(reconciled, [true])
    assert.equal(client.getQueryCache().getAll().length, 0)
    assert.equal(calls.filter((call) => call.startsWith('GET')).length, 0)
  }
  const { client, mutation, api, reconciled } = fixture(t)
  client.setQueryData(memberKeys(scope).roster, [])
  t.mock.method(api, 'removeMember', async () => {
    throw new ApiError('Last owner', 409)
  })
  await assert.rejects(
    mutation.mutate({ type: 'remove', id, self: true }),
    /Last owner/,
  )
  assert.deepEqual(reconciled, [])
  assert.deepEqual(client.getQueryData(memberKeys(scope).roster), [])
})

test('a lost invitation response refreshes only invitations and never sends again', async (t) => {
  const { client, api, mutation, calls, request } = fixture(t)
  const issued = invitationOptions(scope, request, true)
  t.after(new QueryObserver(client, issued).subscribe(() => {}))
  await client.fetchQuery(issued)
  calls.length = 0
  const send = t.mock.method(api, 'createInvitation', async () => {
    throw new ApiError('Connection lost')
  })
  await assert.rejects(
    mutation.mutate({
      type: 'invite',
      input,
      attemptKey: 'attempt',
      persisted: JSON.stringify(input),
    }),
    /lost/,
  )
  assert.equal(send.mock.callCount(), 1)
  assert.deepEqual(calls, ['GET invitations'])
})

test('cancelled queued reads skip the endpoint and late writes cannot refresh a departed workspace', async (t) => {
  const { client, request, mutation, calls, api, leave, reconciled } =
    fixture(t)
  const queued = Promise.withResolvers<void>()
  const delayed: AccountRequest = async (run) => {
    await queued.promise
    return request(run)
  }
  const read = client
    .fetchQuery(rosterOptions(scope, delayed))
    .catch(() => undefined)
  await client.cancelQueries()
  queued.resolve()
  await read
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<void>()
  t.mock.method(api, 'removeMember', async () => {
    started.resolve()
    await pending.promise
  })
  const write = mutation.mutate({ type: 'remove', id, self: true })
  await started.promise
  leave()
  pending.resolve()
  await write
  assert.deepEqual(calls, [])
  assert.deepEqual(reconciled, [false])
  assert.equal(client.getQueryCache().getAll().length, 0)
})

test('settings publish to the originating organization after switching and retain drafts on failure', async (t) => {
  const { client, api, request, leave } = fixture(t)
  const organization = {
    id: scope.organizationId,
    name: 'Original',
    description: 'Before',
    role: 'owner' as const,
  }
  const draft = { name: 'Edited' }
  const other = { ...organization, id: randomUUID(), name: 'Other' }
  let organizations: OrganizationSummary[] = [organization, other]
  let active = true
  const mutation = new MutationObserver(
    client,
    organizationSettingsMutation(
      organization,
      () => active,
      () => true,
      request,
      async () => assert.fail(),
      (updated) => {
        organizations = organizations.map((org) =>
          org.id === updated.id ? updated : org,
        )
      },
    ),
  )
  const update = t.mock.method(api, 'updateOrganization', async () => {
    throw new ApiError('Offline')
  })
  assert.match((await mutation.mutate(draft))!, /Offline/)
  assert.equal(update.mock.callCount(), 1)
  assert.deepEqual(
    organizationChanges({ ...organization, description: 'Concurrent' }, draft),
    draft,
  )
  update.mock.restore()
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<void>()
  t.mock.method(api, 'updateOrganization', async () => {
    started.resolve()
    await pending.promise
    return { organization: { ...organization, name: 'Edited' } }
  })
  const write = mutation.mutate(draft)
  await started.promise
  active = false
  leave()
  pending.resolve()
  assert.match((await write)!, /workspace changed/)
  assert.deepEqual(organizations, [{ ...organization, name: 'Edited' }, other])
})

test('cached lists stay hidden on reentry and during refetch until a fresh success', async (t) => {
  const { client, request, api } = fixture(t)
  const roster = rosterOptions(scope, request)
  const invitations = invitationOptions(scope, request, true)
  await Promise.all([client.fetchQuery(roster), client.fetchQuery(invitations)])
  const members = new QueryObserver(client, roster)
  const issued = new QueryObserver(client, invitations)
  assert.equal(freshData(members.getCurrentResult()), undefined)
  assert.equal(freshData(issued.getCurrentResult()), undefined)
  const gate = Promise.withResolvers<void>()
  t.mock.method(api, 'members', async () => {
    await gate.promise
    return { members: [] }
  })
  t.mock.method(api, 'invitations', async () => {
    await gate.promise
    throw new ApiError('Demoted', 403)
  })
  t.after(members.subscribe(() => {}))
  t.after(issued.subscribe(() => {}))
  assert.equal(freshData(members.getCurrentResult()), undefined)
  assert.equal(freshData(issued.getCurrentResult()), undefined)
  gate.resolve()
  await Promise.all([members.refetch(), issued.refetch()])
  assert.deepEqual(freshData(members.getCurrentResult()), [])
  assert.deepEqual(
    freshData({ ...members.getCurrentResult(), isFetching: true }, true),
    [],
  )
  assert.equal(
    freshData(
      { ...members.getCurrentResult(), isFetchedAfterMount: false },
      true,
    ),
    undefined,
  )
  assert.equal(
    freshData({ ...members.getCurrentResult(), isSuccess: false }, true),
    undefined,
  )
  assert.equal(freshData(issued.getCurrentResult()), undefined)
  assert.equal(issued.getCurrentResult().isError, true)
  assert.equal(
    freshData({ ...members.getCurrentResult(), isFetching: true }),
    undefined,
  )
})

test('uncertain self-demotion reconciles across selection changes but never after account replacement', async (t) => {
  for (const replaced of [false, true]) {
    const { mutation, api, leave, replaceAccount, reconciled } = fixture(t)
    const started = Promise.withResolvers<void>()
    const pending = Promise.withResolvers<void>()
    t.mock.method(api, 'changeMemberRole', async () => {
      started.resolve()
      await pending.promise
      throw new ApiError('Connection lost')
    })
    const write = mutation.mutate({
      type: 'role',
      id,
      role: 'editor',
      self: true,
    })
    await started.promise
    leave()
    if (replaced) replaceAccount()
    pending.resolve()
    await assert.rejects(write, /lost/)
    assert.deepEqual(reconciled, replaced ? [] : [false])
  }
})

test('authorization refusals reconcile the originating account after switching, including settings', async (t) => {
  for (const replaced of [false, true]) {
    const {
      api,
      client,
      request,
      mutation,
      leave,
      replaceAccount,
      reconciled,
    } = fixture(t)
    const organization = {
      id: scope.organizationId,
      name: 'Original',
      description: null,
      role: 'owner' as const,
    }
    let currentAccount = true
    const settings = new MutationObserver(
      client,
      organizationSettingsMutation(
        organization,
        () => false,
        () => currentAccount,
        request,
        async () => {
          reconciled.push(false)
        },
        () => assert.fail(),
      ),
    )
    const memberResponse = Promise.withResolvers<never>()
    const settingsResponse = Promise.withResolvers<never>()
    const memberStarted = Promise.withResolvers<void>()
    const settingsStarted = Promise.withResolvers<void>()
    t.mock.method(api, 'removeMember', () => {
      memberStarted.resolve()
      return memberResponse.promise
    })
    t.mock.method(api, 'updateOrganization', () => {
      settingsStarted.resolve()
      return settingsResponse.promise
    })
    const remove = assert.rejects(
      mutation.mutate({ type: 'remove', id, self: false }),
      /Denied/,
    )
    const update = settings.mutate({ name: 'Changed' })
    await Promise.all([memberStarted.promise, settingsStarted.promise])
    leave()
    if (replaced) {
      replaceAccount()
      currentAccount = false
    }
    memberResponse.reject(new ApiError('Denied', 403))
    settingsResponse.reject(new ApiError('Gone', 404))
    await remove
    assert.equal(await update, 'Gone')
    assert.deepEqual(reconciled, replaced ? [] : [false, false])
  }
})

test('definitive invitation outcomes settle storage before the list refresh completes', async (t) => {
  const entries = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      removeItem: (key: string) => entries.delete(key),
    },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'sessionStorage'))
  for (const rejected of [false, true]) {
    const { client, api, request, mutation } = fixture(t)
    const options = invitationOptions(scope, request, true)
    await client.fetchQuery(options)
    t.after(
      new QueryObserver(client, {
        ...options,
        refetchOnMount: false,
      }).subscribe(() => {}),
    )
    const started = Promise.withResolvers<void>()
    const refresh = Promise.withResolvers<void>()
    t.mock.method(api, 'invitations', async () => {
      started.resolve()
      await refresh.promise
      return { invitations: [] }
    })
    t.mock.method(api, 'createInvitation', async () => {
      if (rejected) throw new ApiError('Invalid email', 400)
      return {
        invitation: {
          ...input,
          id,
          invitedById: scope.userId,
          status: 'pending',
          createdAt: '2027-01-01T00:00:00Z',
          expiresAt: '2027-01-08T00:00:00Z',
          acceptedAt: null,
          revokedAt: null,
        },
      }
    })
    const key = 'attempt'
    const persisted = JSON.stringify({
      ...input,
      id: randomUUID(),
      previousIds: [],
    })
    entries.set(key, persisted)
    const write = mutation.mutate({
      type: 'invite',
      input,
      attemptKey: key,
      persisted,
    })
    const completion = rejected ? assert.rejects(write, /Invalid email/) : write
    await started.promise
    assert.equal(entries.has(key), false)
    assert.equal(mutation.getCurrentResult().isPending, true)
    refresh.resolve()
    await completion
  }
})
