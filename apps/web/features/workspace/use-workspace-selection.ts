import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  useRouter,
  useParams,
  usePathname,
  useSearchParams,
} from 'next/navigation'
import { ApiError } from '@/lib/api-client'
import type {
  AccountSnapshot,
  AccountRequest,
} from '@/features/auth/session-client'
import type { Connection } from './use-account-session'
import { workspacePage } from './workspace-pages'

export function useWorkspaceSelection(
  account: AccountSnapshot,
  session: Connection['session'],
  reconcileSessionChange: <T>(run: () => Promise<T>) => Promise<T>,
) {
  const router = useRouter()
  const section = workspacePage(usePathname())
  const { id: contractId } = useParams<{ id?: string }>()
  const params = useSearchParams()
  const linkedOrganization =
    section === 'Contracts' ? params.get('organizationId') : null
  const [selected, setSelected] = useState('')
  const selectionVersion = useRef(0)
  useEffect(
    () => () => {
      selectionVersion.current++
    },
    [],
  )
  const linked = account.organizations.find(
    ({ id }) => id === linkedOrganization,
  )
  const unavailable = linkedOrganization !== null && !linked
  // Keep the linked workspace selected when navigating away from contracts.
  useEffect(() => {
    if (linked) setSelected(linked.id)
  }, [linked])
  const current =
    linked ??
    account.organizations.find(({ id }) => id === selected) ??
    account.organizations[0]
  // Key the scope to the tenant selection, even if the user switches away and back.
  const scope = useMemo(
    () => ({ id: current?.id }),
    [current?.id, current?.role],
  )
  const activeScope = useRef<typeof scope | null>(null)
  useLayoutEffect(() => {
    activeScope.current = scope
    return () => {
      activeScope.current = null
    }
  }, [scope])
  const request = useCallback<AccountRequest>(
    (run) =>
      reconcileSessionChange(() =>
        session.withAccount(account, async (api) => {
          if (activeScope.current !== scope)
            throw new ApiError(
              'The workspace changed before the request could start.',
            )
          return run(api)
        }),
      ),
    [account, scope, session, reconcileSessionChange],
  )

  const isAccountCurrent = () => {
    const marker = session.state()
    return marker?.kind === 'active' && marker.revision === account.revision
  }

  const isCurrent = () => activeScope.current === scope && isAccountCurrent()

  function switchOrganization(id: string) {
    selectionVersion.current++
    if (id !== current?.id) activeScope.current = null
    setSelected(id)
    router.push('/dashboard')
  }
  return {
    router,
    section,
    contractId,
    current,
    unavailable,
    request,
    selectionVersion,
    setSelected,
    switchOrganization,
    isCurrent,
    isAccountCurrent,
  }
}
