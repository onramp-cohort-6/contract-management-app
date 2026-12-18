'use client'

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Organization, Role } from '@/lib/demo-models'
import {
  initialDemoSession,
  permittedRolePreviews,
  readDemoSession,
  reconcileDemoSession,
  writeDemoSession,
  type DemoSession,
} from './demo-session'

type Workspace = {
  ready: boolean
  session: DemoSession
  organization: Organization
  canEdit: boolean
  owner: boolean
  updateSession: (update: (current: DemoSession) => DemoSession) => void
  persistSession: (update: (current: DemoSession) => DemoSession) => void
  updateOrganization: (
    update: (current: Organization) => Partial<Organization>,
  ) => void
  previewRole: Role
  setRolePreview: (role: Role) => void
}

const WorkspaceContext = createContext<Workspace | null>(null)
const NotificationsContext = createContext<((message: string) => void) | null>(
  null,
)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [storedSession, setSession] = useState<DemoSession | null>(null)
  const [restorationFailed, setRestorationFailed] = useState(false)
  const [rolePreview, setRolePreview] = useState<Role>()
  const latestSession = useRef(initialDemoSession)
  const mounted = useRef(false)
  const session = storedSession ?? initialDemoSession
  const previewRole =
    rolePreview && permittedRolePreviews(session.role).includes(rolePreview)
      ? rolePreview
      : session.role
  const organization =
    session.organizations.find((item) => item.id === session.orgId) ??
    session.organizations[0]

  const updateSession = useCallback(
    (
      update: (current: DemoSession) => DemoSession,
      requirePersistence = false,
    ) => {
      if (!mounted.current) {
        if (requirePersistence)
          throw new Error('The workspace is no longer open.')
        return
      }
      const previous = latestSession.current
      const next = reconcileDemoSession(update(previous))
      if (!writeDemoSession(next) && requirePersistence) {
        throw new Error(
          'The browser could not save this workspace change. Try again.',
        )
      }
      latestSession.current = next
      setSession(next)
      if (
        next.orgId !== previous.orgId ||
        next.profileEmail !== previous.profileEmail ||
        next.role !== previous.role ||
        next.authenticated !== previous.authenticated
      ) {
        setRolePreview(undefined)
      }
    },
    [],
  )

  const persistSession = useCallback(
    (update: (current: DemoSession) => DemoSession) =>
      updateSession(update, true),
    [updateSession],
  )

  useEffect(() => {
    mounted.current = true
    try {
      const restored = readDemoSession() ?? initialDemoSession
      updateSession(() => restored)
    } catch {
      setRestorationFailed(true)
    }
    return () => {
      mounted.current = false
    }
  }, [updateSession])

  function updateOrganization(
    update: (current: Organization) => Partial<Organization>,
  ) {
    updateSession((current) => ({
      ...current,
      organizations: current.organizations.map((item) =>
        item.id === organization.id ? { ...item, ...update(item) } : item,
      ),
    }))
  }

  if (restorationFailed) {
    return (
      <main className="p-6">
        <p role="alert">
          The saved demo session could not be restored. Your browser data was
          kept.
        </p>
      </main>
    )
  }

  return (
    <WorkspaceContext
      value={{
        ready: storedSession !== null,
        session,
        organization,
        canEdit: session.authenticated && previewRole !== 'Viewer',
        owner: session.authenticated && previewRole === 'Owner',
        updateSession,
        persistSession,
        updateOrganization,
        previewRole,
        setRolePreview,
      }}
    >
      <Notifications>{children}</Notifications>
    </WorkspaceContext>
  )
}

function Notifications({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const notify = useCallback((next: string) => {
    setMessage(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(''), 2800)
  }, [])

  return (
    <NotificationsContext value={notify}>
      {children}
      {message && (
        <div
          className="fixed right-4 bottom-4 z-[110] max-w-[calc(100vw-32px)] rounded-xl bg-slate-800 px-4 py-3 text-sm text-white shadow-xl [overflow-wrap:anywhere] motion-safe:animate-[menu-in_0.16s_ease-out]"
          role="status"
        >
          {message}
        </div>
      )}
    </NotificationsContext>
  )
}

export function useWorkspace() {
  const workspace = use(WorkspaceContext)
  if (!workspace) throw new Error('WorkspaceProvider is required')
  return workspace
}

export function useNotification() {
  const notify = use(NotificationsContext)
  if (!notify) throw new Error('WorkspaceProvider is required')
  return notify
}
