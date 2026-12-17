import type { ReactNode } from 'react'
import { WorkspaceFrame } from '@/features/workspace/components/workspace-frame'
import { WorkspaceProvider } from '@/features/workspace/workspace-provider'

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider>
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </WorkspaceProvider>
  )
}
