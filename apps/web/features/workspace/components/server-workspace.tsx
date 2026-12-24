'use client'

import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from 'next/navigation'
import {
  createOrganizationIntentSchema,
  type CreateOrganizationIntent,
  type OrganizationSummary,
} from '@pactly/contracts'
import {
  ApiError,
  createApiClient,
  errorMessage,
  isTerminalOrganizationCreationError,
} from '@/lib/api-client'
import { AccountSignIn } from '@/features/auth/components/account-sign-in'
import { AccountInvitationDialog } from '@/features/auth/components/account-invitation-dialog'
import { AuthCard } from '@/features/auth/components/auth-card'
import {
  createBrowserSessionClient,
  AccountSessionChangedError,
  type AccountSnapshot,
  type AccountRequest,
} from '@/features/auth/session-client'
import { AccountContractManager } from '@/features/contracts/components/account-contract-manager'
import { AccountQueryProvider } from '@/components/account-query-provider'
import { ContractDetailSkeleton } from '@/features/contracts/components/contract-detail-skeleton'
import { ContractLibrarySkeleton } from '@/features/contracts/components/contract-library-skeleton'
import { AccountMembers } from '@/features/members/components/account-members'
import { AccountSettings } from '@/features/settings/components/account-settings'
import { SettingsSkeleton } from '@/features/settings/components/settings-skeleton'
import { roleLabels } from '../account-roles'
import { Button } from '@/components/ui/button'
import { BookOpen, Building2, Mail } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { WorkspacePending, workspacePage } from './workspace-frame'
import { WorkspaceShell } from './workspace-shell'
import { AccountDashboard } from './account-dashboard'
import { OrganizationDialog } from './organization-dialog'
import { WorkspaceEmptyState } from './workspace-empty-state'

type Connection = {
  api: ReturnType<typeof createApiClient>
  session: ReturnType<typeof createBrowserSessionClient>
}
type View =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'signed-out'; marker: ReturnType<Connection['session']['state']> }
  | { state: 'ready'; account: AccountSnapshot }

export function ServerWorkspace() {
  const [connection, setConnection] = useState<Connection>()
  const [failure, setFailure] = useState('')
  useEffect(() => {
    try {
      const api = createApiClient(process.env.NEXT_PUBLIC_API_URL ?? '')
      setConnection({ api, session: createBrowserSessionClient(api) })
    } catch (error) {
      setFailure(errorMessage(error))
    }
  }, [])

  if (failure) return <WorkspaceError message={failure} />
  return connection ? (
    <Suspense fallback={<WorkspacePending />}>
      <ConnectedWorkspace {...connection} />
    </Suspense>
  ) : (
    <WorkspacePending />
  )
}

function WorkspaceError({
  message,
  retry,
}: {
  message: string
  retry?: () => void
}) {
  return (
    <AuthCard
      title="Workspace unavailable"
      description="Pactly could not restore your account workspace."
      footer={
        <a
          className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:underline"
          href="/dashboard?mode=demo"
        >
          Open demo workspace
        </a>
      }
    >
      <p
        role="alert"
        className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm leading-relaxed text-destructive"
      >
        {message}
      </p>
      {retry && (
        <Button size="lg" onClick={retry}>
          Retry
        </Button>
      )}
    </AuthCard>
  )
}

function ConnectedWorkspace({ api, session }: Connection) {
  const [view, setView] = useState<View>({ state: 'loading' })
  const generation = useRef(0)
  const load = useCallback(
    async (showLoading = false) => {
      const attempt = ++generation.current
      if (showLoading) setView({ state: 'loading' })
      try {
        const account = await session.restore()
        if (generation.current !== attempt) return
        const marker = session.state()
        if (!account) setView({ state: 'signed-out', marker })
        else if (
          marker?.kind === 'active' &&
          marker.revision === account.revision
        )
          setView({ state: 'ready', account })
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
    async <T,>(run: () => Promise<T>) => {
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

  if (view.state === 'loading') return <WorkspacePending />
  if (view.state === 'error')
    return (
      <WorkspaceError message={view.message} retry={() => void load(true)} />
    )
  if (view.state === 'signed-out') {
    const operation =
      view.marker?.kind === 'logout' ? view.marker.operation : undefined
    const notice = operation
      ? 'Sign-out could not be confirmed. You can retry it or sign in again.'
      : view.marker?.kind === 'reauthenticate'
        ? 'Your session could not be confirmed. Sign in again to continue.'
        : view.marker?.kind === 'expired'
          ? 'Your session expired. Sign in again to continue.'
          : undefined
    return (
      <AccountSignIn
        api={api}
        onRegisterInvitation={session.registerFromInvitation}
        notice={notice}
        onLogin={async (credentials) => {
          await session.login(credentials)
          await load(true)
        }}
        onRetryLogout={
          operation
            ? () => void signOut(() => session.retryLogout(operation))
            : undefined
        }
      />
    )
  }
  return (
    <AccountWorkspace
      key={`${view.account.user.id}:${view.account.revision}`}
      account={view.account}
      session={session}
      reconcile={load}
      reconcileSessionChange={reconcileSessionChange}
      onOrganizationSaved={(updated) => {
        const marker = session.state()
        if (
          marker?.kind !== 'active' ||
          marker.revision !== view.account.revision
        )
          return
        setView((current) => {
          if (
            current.state !== 'ready' ||
            current.account.revision !== view.account.revision
          )
            return current
          return {
            state: 'ready',
            account: {
              ...current.account,
              organizations: current.account.organizations.map((org) =>
                org.id === updated.id
                  ? {
                      ...org,
                      name: updated.name,
                      description: updated.description,
                    }
                  : org,
              ),
            },
          }
        })
      }}
      apiOrigin={api.origin}
      signOut={() => void signOut(() => session.logout(view.account))}
      intentKey={`pactly:organization-creation:${api.origin}:${view.account.user.id}`}
      create={async (input) => {
        const organization = await reconcileSessionChange(() =>
          session.createOrganization(view.account, input),
        )
        const currentSession = session.state()
        if (
          currentSession?.kind === 'active' &&
          currentSession.revision === view.account.revision
        ) {
          setView((current) => {
            if (
              current.state !== 'ready' ||
              current.account.revision !== view.account.revision
            )
              return current
            return {
              state: 'ready',
              account: {
                ...current.account,
                organizations: [
                  ...current.account.organizations.filter(
                    ({ id }) => id !== organization.id,
                  ),
                  organization,
                ],
              },
            }
          })
        }
        return organization.id
      }}
    />
  )
}

const deferred = {
  Templates: {
    title: 'Template library is unavailable',
    description:
      'Templates and document previews are not connected to account workspaces yet.',
    Icon: BookOpen,
  },
}

export function organizationCreationDestination(
  startUrl: string,
  currentUrl: URL,
) {
  if (currentUrl.href === startUrl && currentUrl.pathname !== '/dashboard')
    return '/dashboard'
}

function AccountWorkspace({
  account,
  signOut,
  create,
  intentKey,
  session,
  reconcile,
  reconcileSessionChange,
  onOrganizationSaved,
  apiOrigin,
}: {
  account: AccountSnapshot
  signOut: () => void
  create: (input: CreateOrganizationIntent) => Promise<string>
  intentKey: string
  session: Connection['session']
  reconcile: () => Promise<void>
  reconcileSessionChange: <T>(run: () => Promise<T>) => Promise<T>
  onOrganizationSaved: (organization: OrganizationSummary) => void
  apiOrigin: string
}) {
  const router = useRouter()
  const section = workspacePage(usePathname())
  const { id: contractId } = useParams<{ id?: string }>()
  const params = useSearchParams()
  const linkedOrganization =
    section === 'Contracts' ? params.get('organizationId') : null
  const [selected, setSelected] = useState('')
  const [dialog, setDialog] = useState<'create' | 'accept' | null>(null)
  const [pending, setPending] = useState(() => {
    try {
      const stored = sessionStorage.getItem(intentKey)
      return stored
        ? createOrganizationIntentSchema.safeParse(JSON.parse(stored)).data
        : undefined
    } catch {
      return undefined
    }
  })
  const saving = useRef(false)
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
  const scope = useMemo(() => ({ id: current?.id }), [current?.id])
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
  const openCreate = () => setDialog('create')
  const openAccept = () => setDialog('accept')
  const closeDialog = () => setDialog(null)
  const createLabel = pending
    ? 'Resume organization creation'
    : 'Create organization'
  const acceptAction = (
    <Button variant="outline" onClick={openAccept}>
      <Mail size={16} aria-hidden="true" />
      Accept invitation
    </Button>
  )
  const acceptInvitation = async (token: string) => {
    const version = selectionVersion.current
    try {
      const result = await request((api) => api.acceptInvitation({ token }))
      await reconcile()
      if (version === selectionVersion.current) {
        setSelected(result.organizationId)
        router.push('/dashboard')
      }
    } catch (cause) {
      await reconcile()
      throw cause
    }
  }
  const createAndSelect = async (name: string) => {
    if (saving.current) return
    const startUrl = window.location.href
    const version = selectionVersion.current
    const input =
      pending ??
      createOrganizationIntentSchema.safeParse({
        name,
        requestId: crypto.randomUUID(),
      }).data
    if (!input) throw new ApiError('Enter a valid organization name.')

    // Persist before sending so a retry from a new form or a reloaded tab uses
    // the same request ID, even if the original response never arrives.
    sessionStorage.setItem(intentKey, JSON.stringify(input))
    setPending(input)
    saving.current = true
    try {
      const id = await create(input)
      sessionStorage.removeItem(intentKey)
      setPending(undefined)
      if (version !== selectionVersion.current) return
      setSelected(id)
      closeDialog()
      const destination = organizationCreationDestination(
        startUrl,
        new URL(window.location.href),
      )
      if (destination) router.push(destination)
    } catch (error) {
      if (isTerminalOrganizationCreationError(error)) {
        sessionStorage.removeItem(intentKey)
        setPending(undefined)
      }
      throw error
    } finally {
      saving.current = false
    }
  }
  const workspaceDialog =
    dialog === 'create' ? (
      <OrganizationDialog
        create={createAndSelect}
        pending={pending}
        onClose={closeDialog}
      />
    ) : dialog === 'accept' ? (
      <AccountInvitationDialog
        email={account.user.email}
        accept={acceptInvitation}
        onClose={closeDialog}
      />
    ) : null

  if (!current)
    return (
      <>
        <AuthCard
          title="Create an organization"
          description="Your account has no workspaces yet. Create an organization or join a team with an invitation."
          footer={
            <Button variant="link" onClick={signOut}>
              Sign out
            </Button>
          }
        >
          <div className="grid gap-3">
            <Button size="lg" onClick={openCreate}>
              <Building2 size={17} aria-hidden="true" />
              {createLabel}
            </Button>
            <Button size="lg" variant="outline" onClick={openAccept}>
              <Mail size={17} aria-hidden="true" />
              Accept invitation
            </Button>
          </div>
        </AuthCard>
        {workspaceDialog}
      </>
    )

  const deferredSection = section === 'Templates' ? deferred[section] : null
  return (
    <>
      <WorkspaceShell
        accountMode
        page={section}
        org={current}
        workspaces={account.organizations}
        profileName={account.user.name}
        profileEmail={account.user.email}
        role={roleLabels[current.role]}
        onSwitchOrganization={({ id }) => {
          selectionVersion.current++
          if (id !== current.id) activeScope.current = null
          closeDialog()
          setSelected(id)
          router.push('/dashboard')
        }}
        onSignOut={signOut}
        onProfileSettings={() => router.push('/settings?tab=personal')}
        createOrganization={{ label: createLabel, onSelect: openCreate }}
        onAcceptInvitation={openAccept}
        modeLink={{
          href: '/dashboard?mode=demo',
          label: 'Open demo workspace',
        }}
      >
        {section === 'Dashboard' ? (
          <AccountDashboard
            organization={current}
            onCreate={openCreate}
            createLabel={createLabel}
            acceptAction={acceptAction}
          />
        ) : section === 'Members' ? (
          <AccountMembers
            key={current.id}
            organizationId={current.id}
            userId={account.user.id}
            owner={current.role === 'owner'}
            request={request}
            reconcile={reconcile}
            attemptKey={`pactly:invitation-attempt:${apiOrigin}:${account.user.id}:${current.id}`}
            acceptAction={acceptAction}
          />
        ) : section === 'Settings' ? (
          <Suspense fallback={<SettingsSkeleton />}>
            <AccountSettings
              onSaved={onOrganizationSaved}
              key={current.id}
              organization={current}
              name={account.user.name}
              email={account.user.email}
              request={request}
              reconcile={reconcile}
            />
          </Suspense>
        ) : unavailable ? (
          <Card>
            <WorkspaceEmptyState
              icon={<Building2 aria-hidden="true" />}
              title="Workspace unavailable"
              description="This link requires access to a workspace you cannot open."
              action={
                <Button onClick={() => router.push('/dashboard')}>
                  Back to dashboard
                </Button>
              }
              className="py-12"
            />
          </Card>
        ) : section === 'Contracts' ? (
          <Suspense
            fallback={
              contractId ? (
                <ContractDetailSkeleton />
              ) : (
                <ContractLibrarySkeleton />
              )
            }
          >
            <AccountQueryProvider
              key={`${account.revision}:${current.id}:${current.role}`}
            >
              <AccountContractManager
                key={contractId ?? 'library'}
                scope={{
                  userId: account.user.id,
                  revision: account.revision,
                  organizationId: current.id,
                }}
                role={current.role}
                intentKey={`pactly:contract-creation:${apiOrigin}:${account.user.id}:${current.id}`}
                contractId={contractId}
                request={request}
                reconcile={reconcile}
              />
            </AccountQueryProvider>
          </Suspense>
        ) : (
          deferredSection && (
            <section className="mx-auto w-full max-w-[1100px] space-y-5">
              <h1>{section}</h1>
              <Card>
                <WorkspaceEmptyState
                  icon={<deferredSection.Icon aria-hidden="true" />}
                  title={deferredSection.title}
                  description={deferredSection.description}
                  action={
                    <Button
                      variant="outline"
                      onClick={() => router.push('/dashboard')}
                    >
                      Back to dashboard
                    </Button>
                  }
                  className="py-12"
                />
              </Card>
            </section>
          )
        )}
      </WorkspaceShell>
      {workspaceDialog}
    </>
  )
}
