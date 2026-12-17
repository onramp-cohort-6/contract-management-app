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
import { deletePdf } from '@/lib/demo-documents'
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
  persistSession: (update: (current: DemoSession) => DemoSession) => void
  stagePdf: () => string
  finishPdf: (key: string, saved: boolean) => Promise<void>
  discardPdf: (key: string) => Promise<boolean>
  updateOrganization: (
    update: (current: Organization) => Partial<Organization>,
  ) => void
  setRole: (role: Role) => void
}

const WorkspaceContext = createContext<Workspace | null>(null)
const NotificationsContext = createContext<((message: string) => void) | null>(
  null,
)
const activePdfUploads = new Set<string>()

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [storedSession, setSession] = useState<DemoSession | null>(null)
  const latestSession = useRef(initialDemoSession)
  const mounted = useRef(false)
  const session = storedSession ?? initialDemoSession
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
      const next = update(latestSession.current)
      if (!writeDemoSession(next) && requirePersistence) {
        throw new Error(
          'The browser could not save the contract record. Try again.',
        )
      }
      latestSession.current = next
      setSession(next)
    },
    [],
  )

  const persistSession = useCallback(
    (update: (current: DemoSession) => DemoSession) =>
      updateSession(update, true),
    [updateSession],
  )

  const discardPdf = useCallback(
    async (key: string) => {
      const session = latestSession.current
      if (
        activePdfUploads.has(key) ||
        !session.pendingPdfDeletes?.includes(key)
      )
        return true
      if (
        session.organizations.some(({ contracts, templates }) =>
          [...contracts, ...templates].some(
            ({ documentKey }) => documentKey === key,
          ),
        )
      )
        return true

      try {
        await deletePdf(key)
        if (mounted.current) {
          persistSession((current) => ({
            ...current,
            pendingPdfDeletes: current.pendingPdfDeletes?.filter(
              (entry) => entry !== key,
            ),
          }))
        }
        return true
      } catch {
        // Keep the queued key for the next workspace restoration.
        return false
      }
    },
    [persistSession],
  )

  function stagePdf() {
    const key = crypto.randomUUID()
    // Record the cleanup key before IndexedDB can store the blob.
    persistSession((current) => ({
      ...current,
      pendingPdfDeletes: [...(current.pendingPdfDeletes ?? []), key],
    }))
    activePdfUploads.add(key)
    return key
  }

  async function finishPdf(key: string, saved: boolean) {
    activePdfUploads.delete(key)
    if (!saved) await discardPdf(key)
  }

  useEffect(() => {
    mounted.current = true
    const restored = readDemoSession() ?? initialDemoSession
    updateSession(() => restored)
    for (const key of restored.pendingPdfDeletes ?? []) void discardPdf(key)
    return () => {
      mounted.current = false
    }
  }, [discardPdf, updateSession])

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
        persistSession,
        stagePdf,
        finishPdf,
        discardPdf,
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
