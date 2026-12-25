import type {
  AuthUser,
  CreateOrganizationIntent,
  OrganizationSummary,
} from '@pactly/contracts'
import { z } from 'zod'
import { ApiError, type createApiClient } from '@/lib/api-client'

type Api = ReturnType<typeof createApiClient>
export type AccountRequest = <T>(run: (api: Api) => Promise<T>) => Promise<T>
export class AccountSessionChangedError extends ApiError {
  constructor() {
    super('Your account session changed. Sign in again to continue.')
  }
}
type SessionBoundary = {
  lock: <T>(run: () => Promise<T>) => Promise<T>
  read: () => string | null
  write: (value: string) => void
  revision: () => string
}

const sessionIdentitySchema = z.object({
  revision: z.uuid(),
  sessionId: z.uuid(),
})
const logoutOperationSchema = sessionIdentitySchema.extend({ id: z.uuid() })
const sessionStateSchema = z.discriminatedUnion('kind', [
  sessionIdentitySchema.extend({ kind: z.literal('active') }),
  z.object({ kind: z.literal('logout'), operation: logoutOperationSchema }),
  z.object({
    kind: z.literal('login'),
    pendingLogout: logoutOperationSchema.optional(),
  }),
  z.object({
    kind: z.literal(['refresh', 'signed-out', 'expired', 'reauthenticate']),
  }),
])

type SessionIdentity = z.infer<typeof sessionIdentitySchema>
type SessionState = z.infer<typeof sessionStateSchema>
type LogoutOperation = z.infer<typeof logoutOperationSchema>
export type AccountSnapshot = SessionIdentity & {
  user: AuthUser
  organizations: OrganizationSummary[]
}

function readSessionState(raw: string | null): SessionState | null {
  if (!raw) return null
  if (raw.startsWith('{')) {
    try {
      return (
        sessionStateSchema.safeParse(JSON.parse(raw)).data ?? {
          kind: 'reauthenticate',
        }
      )
    } catch {
      return { kind: 'reauthenticate' }
    }
  }
  // An older unbound logout marker cannot safely identify the session to revoke.
  if (
    ['changing', 'refreshing', 'reauthenticate', 'logout-failed'].includes(raw)
  )
    return { kind: 'reauthenticate' }
  if (raw === 'signed-out' || raw === 'expired') return { kind: raw }
  return null
}

function sameSession(first: SessionIdentity, second: SessionIdentity) {
  return (
    first.revision === second.revision && first.sessionId === second.sessionId
  )
}

function unauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401
}

export function createSessionClient(api: Api, boundary: SessionBoundary) {
  const state = () => readSessionState(boundary.read())
  const save = (next: SessionState) => boundary.write(JSON.stringify(next))

  // Called under the origin-wide lock so a waiting tab checks the cookies
  // again before attempting any rotation.
  async function identity() {
    const previous = state()
    if (previous?.kind === 'login') {
      save(
        previous.pendingLogout
          ? { kind: 'logout', operation: previous.pendingLogout }
          : { kind: 'reauthenticate' },
      )
      return null
    }
    if (previous?.kind === 'refresh') {
      save({ kind: 'reauthenticate' })
      return null
    }
    if (previous && previous.kind !== 'active') return null

    let authenticated
    try {
      authenticated = await api.me()
    } catch (error) {
      if (!unauthorized(error)) throw error
      save({ kind: 'refresh' })
      try {
        authenticated = await api.refresh()
      } catch (refreshError) {
        // Do not retry a rotation that may have committed before transport failed.
        save({
          kind: unauthorized(refreshError)
            ? previous
              ? 'expired'
              : 'signed-out'
            : 'reauthenticate',
        })
        return null
      }
    }

    const { user, sessionId } = authenticated
    const revision =
      previous?.sessionId === sessionId
        ? previous.revision
        : boundary.revision()
    if (state()?.kind !== 'active' || revision !== previous?.revision)
      save({ kind: 'active', sessionId, revision })
    return { user, sessionId, revision }
  }

  async function finishLogout(operation: LogoutOperation) {
    try {
      await api.logout(operation.sessionId)
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === 'logout_session_mismatch'
      )
        save({ kind: 'reauthenticate' })
      throw error
    }
    save({ kind: 'signed-out' })
  }

  function withAccount<T>(
    expected: AccountSnapshot,
    run: (api: Api) => Promise<T>,
  ) {
    return boundary.lock(async () => {
      const current = await identity()
      if (
        !current ||
        current.user.id !== expected.user.id ||
        !sameSession(current, expected)
      )
        throw new AccountSessionChangedError()
      return run(api)
    })
  }

  return {
    state,
    withAccount,
    restore: (expected?: SessionIdentity) =>
      boundary.lock(async (): Promise<AccountSnapshot | null | undefined> => {
        const marker = state()
        if (
          expected &&
          (marker?.kind !== 'active' || !sameSession(marker, expected))
        )
          return undefined
        const current = await identity()
        if (!current) return null
        if (expected && !sameSession(current, expected)) return undefined
        const { organizations } = await api.organizations()
        return { ...current, organizations }
      }),
    login: (credentials: { email: string; password: string }) =>
      boundary.lock(async () => {
        const previous = state()
        const pendingLogout =
          previous?.kind === 'logout'
            ? previous.operation
            : previous?.kind === 'login'
              ? previous.pendingLogout
              : undefined
        save({ kind: 'login', pendingLogout })
        try {
          const { sessionId } = await api.login(credentials)
          save({ kind: 'active', sessionId, revision: boundary.revision() })
        } catch (error) {
          if (pendingLogout) save({ kind: 'logout', operation: pendingLogout })
          else
            save({
              kind: unauthorized(error) ? 'signed-out' : 'reauthenticate',
            })
          throw error
        }
      }),
    logout: (expected: SessionIdentity) =>
      boundary.lock(async () => {
        const current = state()
        if (current?.kind !== 'active' || !sameSession(current, expected))
          throw new ApiError('Your account session changed.')
        const operation = {
          id: boundary.revision(),
          revision: current.revision,
          sessionId: current.sessionId,
        }
        save({ kind: 'logout', operation })
        await finishLogout(operation)
      }),
    retryLogout: (expected: LogoutOperation) =>
      boundary.lock(async () => {
        const current = state()
        if (
          current?.kind !== 'logout' ||
          current.operation.id !== expected.id ||
          !sameSession(current.operation, expected)
        )
          throw new ApiError('Your sign-out request changed.')
        await finishLogout(current.operation)
      }),
    createOrganization: (
      expected: AccountSnapshot,
      input: CreateOrganizationIntent,
    ) =>
      withAccount(expected, async () => {
        const { organization } = await api.createOrganization(input)
        return organization
      }),
    registerFromInvitation: (body: unknown) =>
      boundary.lock(async () => {
        if (state()?.kind === 'active')
          throw new ApiError(
            'Sign out before creating an account from an invitation.',
          )
        return api.registerFromInvitation(body)
      }),
  }
}

export function createBrowserSessionClient(api: Api) {
  const key = 'pactly:session:' + api.origin
  const locks = navigator.locks
  if (!locks || !globalThis.crypto?.randomUUID) {
    throw new ApiError(
      'Account workspaces require a secure browser with cross-tab lock support.',
    )
  }
  return {
    key,
    ...createSessionClient(api, {
      lock: async (run) => await locks.request(key, run),
      read: () => localStorage.getItem(key),
      write: (value) => localStorage.setItem(key, value),
      revision: () => crypto.randomUUID(),
    }),
  }
}
