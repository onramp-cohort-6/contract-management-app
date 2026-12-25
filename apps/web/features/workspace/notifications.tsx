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
const NotificationsContext = createContext<((message: string) => void) | null>(
  null,
)

export function Notifications({ children }: { children: ReactNode }) {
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

export function useNotification() {
  const notify = use(NotificationsContext)
  if (!notify) throw new Error('WorkspaceProvider is required')
  return notify
}
