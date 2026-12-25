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

import { Notifications } from './notifications'
export { useNotification } from './notifications'

const WorkspaceContext = createContext<Workspace | null>(null)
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

export function useWorkspace() {
  const workspace = use(WorkspaceContext)
  if (!workspace) throw new Error('WorkspaceProvider is required')
  return workspace
}
