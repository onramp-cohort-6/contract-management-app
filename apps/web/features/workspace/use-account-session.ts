import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage, type createApiClient } from '@/lib/api-client'
import {
  AccountSessionChangedError,
  type AccountSnapshot,
  type createBrowserSessionClient,
} from '@/features/auth/session-client'
export type Connection = {
  api: ReturnType<typeof createApiClient>
  session: ReturnType<typeof createBrowserSessionClient>
}
type View =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'signed-out'; marker: ReturnType<Connection['session']['state']> }
  | {
      state: 'ready'
      account: AccountSnapshot
      revalidatingOrganizations: readonly string[]
    }

export function useAccountSession(session: Connection['session']) {
  const [view, setView] = useState<View>({ state: 'loading' })
  const generation = useRef(0)
  const load = useCallback(
    async (
      showLoading = false,
      expected?: AccountSnapshot,
      organizationId?: string,
    ) => {
      const before = session.state()
      if (
        expected &&
        (before?.kind !== 'active' || before.revision !== expected.revision)
      )
        return
      const attempt = ++generation.current
      if (showLoading) setView({ state: 'loading' })
      else if (organizationId && expected) {
        setView((current) =>
          current.state === 'ready' &&
          current.account.revision === expected.revision &&
          !current.revalidatingOrganizations.includes(organizationId)
            ? {
                ...current,
                revalidatingOrganizations: [
                  ...current.revalidatingOrganizations,
                  organizationId,
                ],
              }
            : current,
        )
      }
      try {
        const account = await session.restore(expected)
        if (generation.current !== attempt) return
        const marker = session.state()
        if (!account) {
          // A queued scoped restore can skip after another check expires the session.
          if (
            marker?.kind === 'expired' ||
            (account === null &&
              marker?.kind !== 'active' &&
              marker?.kind !== 'login' &&
              marker?.kind !== 'refresh')
          )
            setView({ state: 'signed-out', marker })
        } else if (
          marker?.kind === 'active' &&
          marker.revision === account.revision
        )
          setView({ state: 'ready', account, revalidatingOrganizations: [] })
      } catch (error) {
        if (generation.current !== attempt) return
        const transient =
          error instanceof ApiError &&
          (!error.status || error.status === 429 || error.status >= 500)
        const marker = transient ? session.state() : null
        setView((current) =>
          transient &&
          current.state === 'ready' &&
          marker?.kind === 'active' &&
          marker.revision === current.account.revision
            ? current
            : { state: 'error', message: errorMessage(error) },
        )
      }
    },
    [session],
  )
  const reconcileSessionChange = useCallback(
    async <T>(run: () => Promise<T>) => {
      try {
        return await run()
      } catch (error) {
        if (error instanceof AccountSessionChangedError) await load(true)
        throw error
      }
    },
    [load],
  )

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== session.key && event.key !== null) return
      const marker = session.state()
      if (marker?.kind === 'refresh') return
      setView((current) =>
        marker?.kind === 'active' &&
        current.state === 'ready' &&
        current.account.revision === marker.revision
          ? current
          : { state: 'loading' },
      )
      void load()
    }
    const checkVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    const restorePage = (event: PageTransitionEvent) => {
      if (event.persisted) void load(true)
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', checkVisible)
    window.addEventListener('pageshow', restorePage)
    const timer = window.setInterval(checkVisible, 60_000)
    void load(true)
    return () => {
      generation.current++
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', checkVisible)
      window.removeEventListener('pageshow', restorePage)
      window.clearInterval(timer)
    }
  }, [load, session])

  async function signOut(run: () => Promise<void>) {
    ++generation.current
    setView({ state: 'loading' })
    try {
      await run()
    } catch {
      // A failed logout is marked in shared storage and can be retried.
    }
    await load()
  }

  function updateOrganizations(
    revision: string,
    update: (
      organizations: AccountSnapshot['organizations'],
    ) => AccountSnapshot['organizations'],
  ) {
    const marker = session.state()
    if (marker?.kind !== 'active' || marker.revision !== revision) return
    setView((current) => {
      if (current.state !== 'ready' || current.account.revision !== revision)
        return current
      return {
        ...current,
        account: {
          ...current.account,
          organizations: update(current.account.organizations),
        },
      }
    })
  }
  return { view, updateOrganizations, load, reconcileSessionChange, signOut }
}
