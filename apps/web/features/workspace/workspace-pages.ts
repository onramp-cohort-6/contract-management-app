const pages = {
  dashboard: 'Dashboard',
  contracts: 'Contracts',
  templates: 'Templates',
  members: 'Members',
  settings: 'Settings',
} as const
export type WorkspacePage = (typeof pages)[keyof typeof pages]

export function workspacePage(pathname: string): WorkspacePage {
  return (
    Object.entries(pages).find(
      ([segment]) => pathname.split('/')[1] === segment,
    )?.[1] ?? 'Dashboard'
  )
}
