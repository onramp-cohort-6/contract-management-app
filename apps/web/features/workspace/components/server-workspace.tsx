'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  createOrganizationIntentSchema,
  type CreateOrganizationIntent,
} from '@pactly/contracts'
import { ApiError, createApiClient, errorMessage } from '@/lib/api-client'
import { AccountSignIn } from '@/features/auth/components/account-sign-in'
import { AuthCard } from '@/features/auth/components/auth-card'
import {
  createBrowserSessionClient,
  type AccountSnapshot,
} from '@/features/auth/session-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fieldClass } from '@/components/layout-classes'
import { WorkspacePending, workspacePage } from './workspace-frame'
import { WorkspaceShell } from './workspace-shell'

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
    <ConnectedWorkspace {...connection} />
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
    >
      <p role="alert" className="mt-4 text-sm text-muted-foreground">
        {message}
      </p>
      {retry && (
        <Button className="mt-4" onClick={retry}>
          Retry
        </Button>
      )}
      <a
        className="mt-4 block text-sm text-primary underline"
        href="/dashboard?mode=demo"
      >
        Open demo workspace
      </a>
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
        if (generation.current === attempt)
          setView({ state: 'error', message: errorMessage(error) })
      }
    },
    [session],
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
      signOut={() => void signOut(() => session.logout(view.account))}
      intentKey={`pactly:organization-creation:${api.origin}:${view.account.user.id}`}
      create={async (input) => {
        const organization = await session.createOrganization(
          view.account,
          input,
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

const roleLabels = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
} as const
const deferred = {
  Contracts:
    'Contract records will be available when server-backed contract management is connected.',
  Templates:
    'Templates and previews will be available when server-backed template management is connected.',
  Members:
    'Member administration and invitations will be available in a later release.',
  Settings:
    'Profile and organization settings will be available in a later release.',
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
}: {
  account: AccountSnapshot
  signOut: () => void
  create: (input: CreateOrganizationIntent) => Promise<string>
  intentKey: string
}) {
  const router = useRouter()
  const section = workspacePage(usePathname())
  const [selected, setSelected] = useState('')
  const [creating, setCreating] = useState(false)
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
  const current =
    account.organizations.find(({ id }) => id === selected) ??
    account.organizations[0]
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
      setCreating(false)
      const destination = organizationCreationDestination(
        startUrl,
        new URL(window.location.href),
      )
      if (destination) router.push(destination)
    } catch (error) {
      // A first 4xx response is definitive. After an uncertain failure, keep
      // the intent even if this retry was rejected before reaching the write.
      if (
        !pending &&
        error instanceof ApiError &&
        error.status &&
        error.status < 500
      ) {
        sessionStorage.removeItem(intentKey)
        setPending(undefined)
      }
      throw error
    } finally {
      saving.current = false
    }
  }

  if (!current)
    return (
      <AuthCard
        title="Create an organization"
        description="You don’t have access to an organization yet. Create one to start your workspace."
      >
        <OrganizationForm create={createAndSelect} pending={pending} />
        <Button variant="link" className="mt-3" onClick={signOut}>
          Sign out
        </Button>
      </AuthCard>
    )

  return (
    <WorkspaceShell
      page={section}
      org={current}
      workspaces={account.organizations}
      profileName={account.user.name}
      profileEmail={account.user.email}
      role={roleLabels[current.role]}
      onSwitchOrganization={({ id }) => {
        selectionVersion.current++
        setCreating(false)
        setSelected(id)
        router.push('/dashboard')
      }}
      onSignOut={signOut}
      modeLink={{ href: '/dashboard?mode=demo', label: 'Open demo workspace' }}
    >
      {section === 'Dashboard' ? (
        <section key={current.id} className="max-w-2xl space-y-4">
          <h1>{current.name}</h1>
          {current.description && (
            <p className="text-sm text-muted-foreground">
              {current.description}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            You can switch between your organizations from the workspace menu.
          </p>
          {creating || pending ? (
            <OrganizationForm
              key={current.id}
              create={createAndSelect}
              pending={pending}
              cancel={() => setCreating(false)}
            />
          ) : (
            <Button variant="outline" onClick={() => setCreating(true)}>
              Create organization
            </Button>
          )}
        </section>
      ) : (
        <section key={current.id} className="max-w-2xl space-y-2">
          <h1>{section}</h1>
          <p className="text-sm text-muted-foreground">{deferred[section]}</p>
        </section>
      )}
    </WorkspaceShell>
  )
}

function OrganizationForm({
  create,
  cancel,
  pending,
}: {
  create: (name: string) => Promise<void>
  cancel?: () => void
  pending?: CreateOrganizationIntent
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  return (
    <form
      className="max-w-md space-y-3"
      onSubmit={async (event) => {
        event.preventDefault()
        if (submitting.current) return
        const name = String(new FormData(event.currentTarget).get('name') ?? '')
        submitting.current = true
        setBusy(true)
        setError('')
        try {
          await create(name)
        } catch (cause) {
          setError(errorMessage(cause))
        } finally {
          submitting.current = false
          setBusy(false)
        }
      }}
    >
      <div className={fieldClass}>
        <Label htmlFor="new-organization">Organization name</Label>
        <Input
          name="name"
          id="new-organization"
          required
          maxLength={200}
          disabled={busy}
          defaultValue={pending?.name}
          readOnly={Boolean(pending)}
        />
      </div>
      {pending && !busy && (
        <p className="text-sm text-muted-foreground">
          Retry this request to check whether the organization was created.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy
            ? 'Creating…'
            : pending
              ? 'Retry creation'
              : 'Create organization'}
        </Button>
        {cancel && !pending && (
          <Button
            variant="outline"
            type="button"
            disabled={busy}
            onClick={cancel}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}
