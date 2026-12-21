'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { WorkspaceProvider } from '../workspace-provider'
import { WorkspaceFrame, WorkspacePending } from './workspace-frame'
import { ServerWorkspace } from './server-workspace'

const modeKey = 'pactly:workspace-mode'

export function WorkspaceAccess({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<'account' | 'demo' | null>(null)
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('mode')
    let selected: 'account' | 'demo' = requested === 'demo' ? 'demo' : 'account'
    try {
      if (requested === 'demo' || requested === 'account') {
        sessionStorage.setItem(modeKey, requested)
      } else if (sessionStorage.getItem(modeKey) === 'demo') {
        selected = 'demo'
      }
    } catch {
      // An explicit choice works for this page even if storage is unavailable.
    }
    setMode(selected)
  }, [])

  if (!mode) return <WorkspacePending />
  if (mode === 'account') return <ServerWorkspace />
  return (
    <WorkspaceProvider>
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </WorkspaceProvider>
  )
}
