import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { CreateInvitationRequest, MembershipRole } from '@pactly/contracts'
import type { AccountRequest } from '@/features/auth/session-client'
import type { WorkspaceScope } from '@/features/workspace/workspace-scope'
import { settleInvitationAttempt } from './invitation-attempt'
import { ApiError } from '@/lib/api-client'

// An observer may start with cached data before its mount refetch runs.
export function freshData<T>(
  query: {
    isFetchedAfterMount: boolean
    isSuccess: boolean
    isFetching: boolean
    data: T | undefined
  },
  keepDuringRefresh = false,
) {
  if (
    query.isFetchedAfterMount &&
    query.isSuccess &&
    (keepDuringRefresh || !query.isFetching)
  )
    return query.data
}

export function memberKeys(scope: WorkspaceScope) {
  return {
    roster: ['members', scope] as const,
    invitations: ['invitations', scope] as const,
  }
}

export function rosterOptions(scope: WorkspaceScope, request: AccountRequest) {
  return queryOptions({
    queryKey: memberKeys(scope).roster,
    networkMode: 'always',
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      request(async (api) => {
        signal.throwIfAborted()
        const { members } = await api.members(scope.organizationId)
        signal.throwIfAborted()
        return members
      }),
  })
}

export function invitationOptions(
  scope: WorkspaceScope,
  request: AccountRequest,
  owner: boolean,
) {
  return queryOptions({
    queryKey: memberKeys(scope).invitations,
    enabled: owner,
    networkMode: 'always',
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      request(async (api) => {
        signal.throwIfAborted()
        const { invitations } = await api.invitations(scope.organizationId)
        signal.throwIfAborted()
        return invitations
      }),
  })
}

export type MemberChange =
  | { type: 'role'; id: string; role: MembershipRole; self: boolean }
  | { type: 'remove'; id: string; self: boolean }
  | { type: 'revoke'; id: string }
  | {
      type: 'invite'
      input: CreateInvitationRequest
      attemptKey: string
      persisted: string
    }

export function needsAccessRefresh(error: unknown) {
  return (
    error instanceof ApiError && [401, 403, 404].includes(error.status ?? 0)
  )
}

export function memberMutation(
  scope: WorkspaceScope,
  request: AccountRequest,
  client: QueryClient,
  isCurrent: () => boolean,
  isAccountCurrent: () => boolean,
  reconcile: (showLoading?: boolean) => Promise<void>,
) {
  const keys = memberKeys(scope)
  return {
    retry: false,
    networkMode: 'always' as const,
    mutationFn: async (change: MemberChange) => {
      function settle(error?: unknown) {
        if (change.type !== 'invite') return false
        try {
          return settleInvitationAttempt(
            change.attemptKey,
            change.persisted,
            error,
          )
        } catch {
          // Unreadable or unavailable storage leaves the attempt unresolved.
          return false
        }
      }
      try {
        await request(async (api) => {
          const id = scope.organizationId
          switch (change.type) {
            case 'role':
              await api.changeMemberRole(id, change.id, { role: change.role })
              break
            case 'remove':
              await api.removeMember(id, change.id)
              break
            case 'invite':
              await api.createInvitation(id, change.input)
              break
            case 'revoke':
              await api.revokeInvitation(id, change.id)
              break
          }
        })
        return settle()
      } catch (error) {
        settle(error)
        throw error
      }
    },
    onSettled: async (
      _: boolean | undefined,
      error: Error | null,
      change: MemberChange,
    ) => {
      const membership = change.type === 'role' || change.type === 'remove'
      if (
        membership &&
        change.self &&
        (!error ||
          !(error instanceof ApiError) ||
          !error.status ||
          error.status >= 500)
      ) {
        // A lost response may still have removed access. Drop private data before restoring.
        if (!isAccountCurrent()) return
        const selected = isCurrent()
        if (selected) client.clear()
        await reconcile(selected)
        return
      }
      if (needsAccessRefresh(error) && isAccountCurrent()) await reconcile()
      if (!isCurrent()) return
      // Offboarding an owner may revoke their outstanding invitations.
      const affected = membership
        ? [keys.roster, keys.invitations]
        : [keys.invitations]
      await Promise.all(
        affected.map((queryKey) =>
          client.cancelQueries({ queryKey, exact: true }),
        ),
      )
      if (!isCurrent()) return
      await Promise.all(
        affected.map((queryKey) =>
          client.invalidateQueries({ queryKey, exact: true }),
        ),
      )
    },
  }
}
