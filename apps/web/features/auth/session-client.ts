import type { AuthUser, OrganizationSummary } from '@pactly/contracts'
import { ApiError, type createApiClient } from '@/lib/api-client'

type Api = ReturnType<typeof createApiClient>
type SessionBoundary = {
  lock: <T>(run: () => Promise<T>) => Promise<T>
  read: () => string | null
  write: (value: string) => void
  revision: () => string
}
export type AccountSnapshot = {
  user: AuthUser
  organizations: OrganizationSummary[]
  revision: string
}

const unavailable = new Set([
  'signed-out',
  'expired',
  'reauthenticate',
  'logout-failed',
])
function unauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401
}

export function createSessionClient(api: Api, boundary: SessionBoundary) {
  // Called only while holding the origin-wide lock. Always re-read the cookies
  // through /me: a different tab may already have refreshed while we waited.
  async function identity() {
    const previous = boundary.read()
    if (previous === 'changing' || previous === 'refreshing') {
      boundary.write('reauthenticate')
      return null
    }
    if (previous && unavailable.has(previous)) return null

    let user: AuthUser
    try {
      user = (await api.me()).user
    } catch (error) {
      if (!unauthorized(error)) throw error
      boundary.write('refreshing')
      try {
        user = (await api.refresh()).user
      } catch (refreshError) {
        // The API may have committed rotation before the response was lost.
        // Persist the stop signal so a waiting tab cannot retry the old cookie.
        boundary.write(
          unauthorized(refreshError)
            ? previous
              ? 'expired'
              : 'signed-out'
            : 'reauthenticate',
        )
        return null
      }
    }
    const revision = previous ?? boundary.revision()
    if (boundary.read() !== revision) boundary.write(revision)
    return { user, revision }
  }

  async function snapshot(current: {
    user: AuthUser
    revision: string
  }): Promise<AccountSnapshot> {
    const { organizations } = await api.organizations()
    return { ...current, organizations }
  }

  return {
    marker: boundary.read,
    restore: () =>
      boundary.lock(async () => {
        const current = await identity()
        return current && snapshot(current)
      }),
    login: (credentials: { email: string; password: string }) =>
      boundary.lock(async () => {
        boundary.write('changing')
        try {
          await api.login(credentials)
        } catch (error) {
          boundary.write(
            error instanceof ApiError && error.status
              ? 'signed-out'
              : 'reauthenticate',
          )
          throw error
        }
        boundary.write(boundary.revision())
      }),
    logout: (expected: string) =>
      boundary.lock(async () => {
        if (boundary.read() !== expected)
          throw new ApiError('Your account session changed.')
        boundary.write('changing')
        try {
          await api.logout()
          boundary.write('signed-out')
        } catch (error) {
          boundary.write('logout-failed')
          throw error
        }
      }),
    createOrganization: (expected: AccountSnapshot, name: string) =>
      boundary.lock(async () => {
        const current = await identity()
        if (
          !current ||
          current.user.id !== expected.user.id ||
          current.revision !== expected.revision
        ) {
          throw new ApiError(
            'Your account session changed. Reload your workspace and try again.',
          )
        }
        const { organization } = await api.createOrganization({ name })
        return organization
      }),
  }
}

export function createBrowserSessionClient(api: Api) {
  const key = `pactly:session:${api.origin}`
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
