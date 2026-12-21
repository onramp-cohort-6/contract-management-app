import type { ReactNode } from 'react'
import { WorkspaceAccess } from '@/features/workspace/components/workspace-access'

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <WorkspaceAccess>{children}</WorkspaceAccess>
}
