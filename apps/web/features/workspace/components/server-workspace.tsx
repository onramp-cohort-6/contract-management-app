'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createApiClient, errorMessage } from '@/lib/api-client'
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
  | { state: 'signed-out'; marker: string | null }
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
        const marker = session.marker()
        if (!account) setView({ state: 'signed-out', marker })
        else if (marker === account.revision)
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
      if (event.key !== session.key || event.newValue === 'refreshing') return
      void load(
        event.newValue === 'changing' ||
          event.newValue === 'signed-out' ||
          event.newValue === 'expired' ||
          event.newValue === 'reauthenticate' ||
          event.newValue === 'logout-failed',
      )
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

  async function signOut(expected: string) {
    ++generation.current
    setView({ state: 'loading' })
    try {
      await session.logout(expected)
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
    const notice =
      view.marker === 'logout-failed'
        ? 'Sign-out could not be confirmed. You can retry it or sign in again.'
        : view.marker === 'reauthenticate'
          ? 'Your session could not be confirmed. Sign in again to continue.'
          : view.marker === 'expired'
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
          view.marker === 'logout-failed'
            ? () => void signOut('logout-failed')
            : undefined
        }
      />
    )
  }
  return (
    <AccountWorkspace
      key={`${view.account.user.id}:${view.account.revision}`}
      account={view.account}
      signOut={() => void signOut(view.account.revision)}
      create={async (name) => {
        const organization = await session.createOrganization(
          view.account,
          name,
        )
        await load()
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

function AccountWorkspace({
  account,
  signOut,
  create,
}: {
  account: AccountSnapshot
  signOut: () => void
  create: (name: string) => Promise<string>
}) {
  const router = useRouter()
  const section = workspacePage(usePathname())
  const [selected, setSelected] = useState('')
  const [creating, setCreating] = useState(false)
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
    const version = selectionVersion.current
    const id = await create(name)
    if (version !== selectionVersion.current) return
    setSelected(id)
    setCreating(false)
    router.push('/dashboard')
  }

  if (!current)
    return (
      <AuthCard
        title="Create an organization"
        description="You don’t have access to an organization yet. Create one to start your workspace."
      >
        <OrganizationForm create={createAndSelect} />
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
          {creating ? (
            <OrganizationForm
              key={current.id}
              create={createAndSelect}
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
}: {
  create: (name: string) => Promise<void>
  cancel?: () => void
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
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create organization'}
        </Button>
        {cancel && (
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
