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
  readDemoSession,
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
  updateOrganization: (
    update: (current: Organization) => Partial<Organization>,
  ) => void
  setRole: (role: Role) => void
}

const WorkspaceContext = createContext<Workspace | null>(null)
const NotificationsContext = createContext<((message: string) => void) | null>(
  null,
)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [storedSession, setSession] = useState<DemoSession | null>(null)
  const session = storedSession ?? initialDemoSession
  const organization =
    session.organizations.find((item) => item.id === session.orgId) ??
    session.organizations[0]

  useEffect(() => setSession(readDemoSession() ?? initialDemoSession), [])
  useEffect(() => {
    if (storedSession) writeDemoSession(storedSession)
  }, [storedSession])

  function updateSession(update: (current: DemoSession) => DemoSession) {
    setSession((current) => update(current ?? initialDemoSession))
  }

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

  return (
    <WorkspaceContext
      value={{
        ready: storedSession !== null,
        session,
        organization,
        canEdit: session.role !== 'Viewer',
        owner: session.role === 'Owner',
        updateSession,
        updateOrganization,
        setRole: (role) => updateSession((current) => ({ ...current, role })),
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
