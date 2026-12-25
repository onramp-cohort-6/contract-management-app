'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import {
  type CreateOrganizationIntent,
  type OrganizationSummary,
} from '@pactly/contracts'
import { createApiClient, errorMessage } from '@/lib/api-client'
import { AccountSignIn } from '@/features/auth/components/account-sign-in'
import { AccountInvitationDialog } from '@/features/auth/components/account-invitation-dialog'
import { AuthCard } from '@/features/auth/components/auth-card'
import {
  createBrowserSessionClient,
  type AccountSnapshot,
} from '@/features/auth/session-client'
import { AccountWorkspaceRoutes } from './account-workspace-routes'
import {
  createOrganization,
  readOrganizationIntent,
  organizationCreationDestination,
} from '../organization-creation'
import { roleLabels } from '../account-roles'
import { Button } from '@/components/ui/button'
import { Building2, Mail } from 'lucide-react'
import { WorkspacePending } from './workspace-frame'
import { WorkspaceShell } from './workspace-shell'
import { OrganizationDialog } from './organization-dialog'
import { useWorkspaceSelection } from '../use-workspace-selection'
import { useAccountSession, type Connection } from '../use-account-session'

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
  const { view, updateOrganizations, load, reconcileSessionChange, signOut } =
    useAccountSession(session)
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
      revalidatingOrganizations={view.revalidatingOrganizations}
      reconcile={(showLoading, organizationId) =>
        load(showLoading, view.account, organizationId)
      }
      reconcileSessionChange={reconcileSessionChange}
      onOrganizationSaved={(updated) => {
        updateOrganizations(view.account.revision, (organizations) =>
          organizations.map((org) =>
            org.id === updated.id
              ? { ...org, name: updated.name, description: updated.description }
              : org,
          ),
        )
      }}
      apiOrigin={api.origin}
      signOut={() => void signOut(() => session.logout(view.account))}
      intentKey={`pactly:organization-creation:${api.origin}:${view.account.user.id}`}
      create={async (input) => {
        const organization = await reconcileSessionChange(() =>
          session.createOrganization(view.account, input),
        )
        updateOrganizations(view.account.revision, (organizations) => [
          ...organizations.filter(({ id }) => id !== organization.id),
          organization,
        ])
        return organization.id
      }}
    />
  )
}

function AccountWorkspace({
  account,
  signOut,
  create,
  intentKey,
  session,
  reconcile,
  revalidatingOrganizations,
  reconcileSessionChange,
  onOrganizationSaved,
  apiOrigin,
}: {
  account: AccountSnapshot
  signOut: () => void
  create: (input: CreateOrganizationIntent) => Promise<string>
  intentKey: string
  session: Connection['session']
  reconcile: (showLoading?: boolean, organizationId?: string) => Promise<void>
  revalidatingOrganizations: readonly string[]
  reconcileSessionChange: <T>(run: () => Promise<T>) => Promise<T>
  onOrganizationSaved: (organization: OrganizationSummary) => void
  apiOrigin: string
}) {
  const {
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
  } = useWorkspaceSelection(account, session, reconcileSessionChange)
  const [dialog, setDialog] = useState<'create' | 'accept' | null>(null)
  const [pending, setPending] = useState(() => {
    try {
      return readOrganizationIntent(intentKey)
    } catch {
      return undefined
    }
  })
  const saving = useRef(false)
  const openCreate = () => {
    try {
      setPending(readOrganizationIntent(intentKey))
    } catch {
      // Submission rechecks storage and surfaces the recovery error.
    }
    setDialog('create')
  }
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
    saving.current = true
    try {
      const id = await createOrganization(
        intentKey,
        name,
        pending,
        create,
        setPending,
      )
      if (version !== selectionVersion.current) return
      setSelected(id)
      closeDialog()
      const destination = organizationCreationDestination(
        startUrl,
        new URL(window.location.href),
      )
      if (destination) router.push(destination)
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
          closeDialog()
          switchOrganization(id)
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
        <AccountWorkspaceRoutes
          account={account}
          current={current}
          section={section}
          contractId={contractId}
          unavailable={unavailable}
          request={request}
          reconcile={reconcile}
          revalidatingAccess={revalidatingOrganizations.includes(current.id)}
          isCurrent={isCurrent}
          isAccountCurrent={isAccountCurrent}
          onOrganizationSaved={onOrganizationSaved}
          apiOrigin={apiOrigin}
          openCreate={openCreate}
          createLabel={createLabel}
          acceptAction={acceptAction}
        />
      </WorkspaceShell>
      {workspaceDialog}
    </>
  )
}
