'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import {
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Layers,
  LogOut,
  Mail,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  UserRound,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { PactlySelect } from '@/components/pactly-select'
import type { Role } from '@/lib/demo-models'
import type { WorkspacePage } from '../workspace-pages'
import { contractHref } from '@/features/contracts/contract-routes'

const navigation: {
  name: WorkspacePage
  icon: typeof FileText
  href?: string
}[] = [
  { name: 'Dashboard', icon: LayoutDashboard, href: '/dashboard' },
  { name: 'Contracts', icon: FileText, href: '/contracts' },
  { name: 'Templates', icon: BookOpen, href: '/templates' },
  { name: 'Members', icon: Users, href: '/members' },
  { name: 'Settings', icon: Settings, href: '/settings' },
]
const navItemClass =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 text-left text-[13px] font-medium text-muted-foreground group-data-[collapsed=true]/sidebar:min-[821px]:justify-center group-data-[collapsed=true]/sidebar:min-[821px]:px-0'
const menuItemClass =
  'flex min-h-10 w-full min-w-0 items-center justify-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] leading-snug font-medium whitespace-normal text-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 [overflow-wrap:anywhere] [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground'

type WorkspaceLink = { id: string; name: string }

export function WorkspaceShell({
  children,
  org,
  workspaces,
  page,
  contract,
  accountMode = false,
  profileName,
  profileEmail,
  role,
  roleOptions,
  onSwitchOrganization,
  onSignOut,
  onProfileSettings,
  onRoleChange,
  notify,
  modeLink,
  createOrganization,
  onAcceptInvitation,
}: {
  children: ReactNode
  org: WorkspaceLink
  workspaces: WorkspaceLink[]
  page: WorkspacePage
  contract?: { id: string; title: string }
  accountMode?: boolean
  profileName: string
  profileEmail: string
  role: Role
  roleOptions?: Role[]
  onSwitchOrganization: (organization: WorkspaceLink) => void
  onSignOut: () => void
  onProfileSettings?: () => void
  onRoleChange?: (role: Role) => void
  notify?: (text: string) => void
  modeLink?: { href: string; label: string }
  createOrganization?: { label: string; onSelect: () => void }
  onAcceptInvitation?: () => void
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [orgMenu, setOrgMenu] = useState(false)
  const [profileMenu, setProfileMenu] = useState(false)
  const drawerRef = useRef<HTMLElement>(null)
  const mobileToggleRef = useRef<HTMLButtonElement>(null)
  const organizationToggleRef = useRef<HTMLButtonElement>(null)
  const profileToggleRef = useRef<HTMLButtonElement>(null)
  const selectWorkspaceAction = (action: () => void) => {
    setOrgMenu(false)
    if (mobileNavOpen) setMobileNavOpen(false)
    else organizationToggleRef.current?.focus()
    action()
  }
  useEffect(() => {
    if (!mobileNavOpen) return
    const media = window.matchMedia('(max-width:820px)')
    const close = () => {
      if (!media.matches) setMobileNavOpen(false)
    }
    media.addEventListener('change', close)
    return () => media.removeEventListener('change', close)
  }, [mobileNavOpen])
  useEffect(() => {
    setMobileNavOpen(false)
    setOrgMenu(false)
    setProfileMenu(false)
  }, [page, contract?.id])
  useEffect(() => {
    if (!mobileNavOpen) return
    const drawer = drawerRef.current
    const toggle = mobileToggleRef.current
    const focusable = () =>
      Array.from(
        drawer?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
        ) || [],
      ).filter((element) => element.getClientRects().length > 0)
    focusable()[0]?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileNavOpen(false)
        return
      }
      if (event.key === 'Tab') {
        const items = focusable()
        if (!items.length) return
        const first = items[0],
          last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      toggle?.focus()
    }
  }, [mobileNavOpen])
  return (
    <>
      {mobileNavOpen && (
        <button
          type="button"
          className="fixed inset-0 z-[39] hidden bg-[#17213866] max-[820px]:block"
          tabIndex={-1}
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside
        id="workspace-navigation"
        data-collapsed={collapsed}
        ref={drawerRef}
        className={`group/sidebar fixed inset-y-0 left-0 z-40 flex w-(--sidebar-width) flex-col border-r border-border bg-card transition-[width] duration-[180ms] max-[820px]:invisible max-[820px]:w-[min(280px,calc(100vw-48px))] max-[820px]:[transform:translateX(-100%)] max-[820px]:transition-[transform,visibility] ${collapsed ? 'min-[821px]:w-18' : ''} ${mobileNavOpen ? 'max-[820px]:visible max-[820px]:[transform:translateX(0)]' : ''}`}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || (!orgMenu && !profileMenu)) return
          event.preventDefault()
          event.stopPropagation()
          setOrgMenu(false)
          setProfileMenu(false)
          const trigger = orgMenu ? organizationToggleRef : profileToggleRef
          trigger.current?.focus()
        }}
      >
        <div className="flex h-[72px] shrink-0 items-center gap-2.5 px-5 text-xl font-bold tracking-tight group-data-[collapsed=true]/sidebar:min-[821px]:justify-center group-data-[collapsed=true]/sidebar:min-[821px]:px-0">
          <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-primary text-white">
            <Layers size={17} />
          </span>
          <span className="group-data-[collapsed=true]/sidebar:min-[821px]:hidden">
            pactly
          </span>
        </div>
        <div className="relative">
          <button
            type="button"
            className="mx-3.5 mb-6 flex min-h-14 w-[calc(100%-28px)] min-w-0 items-center gap-2.5 rounded-lg border border-border bg-card p-2 text-left hover:bg-muted/50 max-[820px]:px-3 group-data-[collapsed=true]/sidebar:min-[821px]:justify-center group-data-[collapsed=true]/sidebar:min-[821px]:border-0 group-data-[collapsed=true]/sidebar:min-[821px]:px-0"
            ref={organizationToggleRef}
            onClick={() => {
              setOrgMenu(!orgMenu)
              setProfileMenu(false)
            }}
            aria-label="Switch organization"
            aria-expanded={orgMenu}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-xs font-semibold text-primary">
              {org.name
                .split(' ')
                .map((x) => x[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </span>
            <span
              className={cn(
                'min-w-0 flex-1 [&_strong]:block [&_strong]:truncate [&_strong]:text-[13px] [&_strong]:font-semibold [&_:is(span,small)]:block [&_:is(span,small)]:truncate [&_:is(span,small)]:text-xs [&_:is(span,small)]:text-muted-foreground',
                'group-data-[collapsed=true]/sidebar:min-[821px]:hidden',
              )}
            >
              <strong>{org.name}</strong>
              <span>{roleOptions ? 'Demo workspace' : 'Workspace'}</span>
            </span>
            <ChevronDown
              className="group-data-[collapsed=true]/sidebar:min-[821px]:hidden"
              size={14}
              color="#9aa5b4"
            />
          </button>
          {orgMenu && (
            <div
              className={cn(
                'z-[45] max-h-[calc(100dvh-9rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1.5 shadow-xl motion-safe:animate-[menu-in_0.15s_ease-out]',
                'absolute top-[calc(100%-16px)] left-3.5 w-[min(236px,calc(100vw-64px))] group-data-[collapsed=true]/sidebar:min-[821px]:top-0 group-data-[collapsed=true]/sidebar:min-[821px]:left-[62px]',
              )}
            >
              {workspaces.map((o) => (
                <Button
                  variant="ghost"
                  className={menuItemClass}
                  type="button"
                  key={o.id}
                  onClick={() => {
                    setOrgMenu(false)
                    organizationToggleRef.current?.focus()
                    onSwitchOrganization(o)
                  }}
                >
                  <span className="min-w-0 flex-1">{o.name}</span>
                  {o.id === org.id && (
                    <Check size={16} aria-label="Current workspace" />
                  )}
                </Button>
              ))}
              {(createOrganization || onAcceptInvitation) && (
                <div className="mt-1 border-t border-border pt-1">
                  {createOrganization && (
                    <Button
                      variant="ghost"
                      className={menuItemClass}
                      onClick={() =>
                        selectWorkspaceAction(createOrganization.onSelect)
                      }
                    >
                      <Plus aria-hidden="true" />
                      {createOrganization.label}
                    </Button>
                  )}
                  {onAcceptInvitation && (
                    <Button
                      variant="ghost"
                      className={menuItemClass}
                      onClick={() => selectWorkspaceAction(onAcceptInvitation)}
                    >
                      <Mail aria-hidden="true" />
                      Accept invitation
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div
          className={cn(
            'mb-2 px-6 text-[10px] font-semibold tracking-widest text-muted-foreground',
            'group-data-[collapsed=true]/sidebar:min-[821px]:hidden',
          )}
        >
          WORKSPACE
        </div>
        <nav
          className="flex min-h-0 flex-col gap-1 overflow-y-auto px-3"
          aria-label="Main navigation"
        >
          {navigation.map(({ name, icon: Icon, href }) => {
            const label = (
              <>
                <Icon size={17} />
                <span className="group-data-[collapsed=true]/sidebar:min-[821px]:hidden">
                  {name}
                </span>
              </>
            )
            return href ? (
              <Link
                href={
                  accountMode && name === 'Contracts'
                    ? contractHref({ organizationId: org.id })
                    : href
                }
                className={cn(
                  navItemClass,
                  'transition-colors hover:bg-muted hover:text-foreground',
                  page === name &&
                    'bg-accent font-semibold! text-primary! shadow-[inset_0_0_0_1px_#dce0ff]',
                )}
                key={name}
                onClick={() => {
                  setMobileNavOpen(false)
                  setOrgMenu(false)
                  setProfileMenu(false)
                }}
                title={name}
                aria-current={page === name ? 'page' : undefined}
              >
                {label}
              </Link>
            ) : (
              <span
                key={name}
                role="link"
                aria-disabled="true"
                aria-label={name}
                title={`${name} is unavailable`}
                className={cn(navItemClass, 'opacity-50')}
              >
                {label}
              </span>
            )
          })}
        </nav>
        <div className="relative mt-auto shrink-0 border-t border-border p-3.5">
          <button
            type="button"
            className={cn(
              'flex min-w-0 items-center gap-2.5 rounded-lg p-1.5 hover:bg-muted max-[820px]:px-3 group-data-[collapsed=true]/sidebar:min-[821px]:justify-center group-data-[collapsed=true]/sidebar:min-[821px]:px-0',
              'w-full border-0 bg-transparent text-left',
            )}
            ref={profileToggleRef}
            onClick={() => {
              setProfileMenu(!profileMenu)
              setOrgMenu(false)
            }}
            aria-label="Account menu"
            aria-expanded={profileMenu}
          >
            <span className="avatar grid size-9 shrink-0 place-items-center rounded-full bg-[#e4e9f3] text-xs font-semibold text-[#465b81]">
              {profileName
                .split(' ')
                .map((x) => x[0])
                .slice(0, 2)
                .join('')}
            </span>
            <span
              className={cn(
                'min-w-0 flex-1 [&_strong]:block [&_strong]:truncate [&_strong]:text-[13px] [&_strong]:font-semibold [&_:is(span,small)]:block [&_:is(span,small)]:truncate [&_:is(span,small)]:text-xs [&_:is(span,small)]:text-muted-foreground',
                'group-data-[collapsed=true]/sidebar:min-[821px]:hidden',
              )}
            >
              <strong>{profileName}</strong>
              <small>{profileEmail}</small>
            </span>
            <MoreHorizontal
              className="group-data-[collapsed=true]/sidebar:min-[821px]:hidden"
              size={16}
              color="#929dab"
            />
          </button>
          {profileMenu && (
            <div
              className={cn(
                'absolute bottom-[calc(100%+4px)] left-3 w-[min(236px,calc(100vw-64px))] max-[820px]:left-3.5 group-data-[collapsed=true]/sidebar:min-[821px]:left-[62px]',
                'z-[45] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1.5 shadow-xl motion-safe:animate-[menu-in_0.15s_ease-out]',
              )}
            >
              {onProfileSettings && (
                <Button
                  variant="ghost"
                  className={menuItemClass}
                  type="button"
                  onClick={() => {
                    setProfileMenu(false)
                    if (mobileNavOpen) setMobileNavOpen(false)
                    else profileToggleRef.current?.focus()
                    onProfileSettings?.()
                  }}
                >
                  <UserRound aria-hidden="true" /> Profile settings
                </Button>
              )}
              {modeLink && (
                <a className={menuItemClass} href={modeLink.href}>
                  <Layers aria-hidden="true" /> {modeLink.label}
                </a>
              )}
              <div className="mt-1 border-t border-border pt-1">
                <Button
                  variant="ghost"
                  className={menuItemClass}
                  type="button"
                  onClick={() => {
                    onSignOut()
                    setProfileMenu(false)
                  }}
                >
                  <LogOut aria-hidden="true" /> Sign out
                </Button>
              </div>
            </div>
          )}
        </div>
      </aside>
      <main
        inert={mobileNavOpen}
        className={`ml-(--sidebar-width) min-h-dvh w-[calc(100%-var(--sidebar-width))] min-w-0 transition-[width,margin-left] duration-[180ms] max-[820px]:ml-0 max-[820px]:w-full ${collapsed ? 'min-[821px]:ml-18 min-[821px]:w-[calc(100%-72px)]' : ''}`}
      >
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-border bg-card px-7 py-2 max-[820px]:px-4 max-[520px]:gap-1.5 max-[520px]:px-3">
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground [&_strong]:truncate [&_strong]:font-medium [&_strong]:text-foreground max-[520px]:gap-[5px] max-[520px]:[&>span]:hidden max-[520px]:[&>svg]:hidden max-[520px]:[&>strong:not(:last-child)]:hidden">
            <Button
              variant="ghost"
              size="icon-lg"
              type="button"
              className={cn(
                'icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary',
                'max-[820px]:hidden',
              )}
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen size={16} />
              ) : (
                <PanelLeftClose size={16} />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon-lg"
              type="button"
              data-mobile-nav-toggle
              ref={mobileToggleRef}
              className={cn(
                'icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary',
                'hidden max-[820px]:inline-flex',
              )}
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              aria-label={
                mobileNavOpen ? 'Close navigation' : 'Open navigation'
              }
              aria-controls="workspace-navigation"
              aria-expanded={mobileNavOpen}
            >
              <PanelLeftOpen size={18} />
            </Button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{page}</strong>
            {contract && (
              <>
                <ChevronRight size={13} />
                <strong>{contract.title}</strong>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 max-[520px]:[&>.icon-button]:hidden max-[520px]:[&>.avatar]:hidden">
            {roleOptions && onRoleChange ? (
              <Label className="flex min-w-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground [&_[data-slot=select-trigger]]:min-w-0">
                <span className="max-[520px]:hidden">Role preview</span>{' '}
                <PactlySelect
                  aria-label="Prototype role switcher"
                  className="min-h-0! border-0! p-0! text-[11px]! text-[#59647a]! max-[520px]:text-xs!"
                  value={role}
                  items={roleOptions}
                  onValueChange={onRoleChange}
                />
              </Label>
            ) : (
              <span
                className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
                aria-label="Workspace role"
              >
                {role}
              </span>
            )}
            {notify && (
              <>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  type="button"
                  className="icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary"
                  aria-label="Help"
                  onClick={() =>
                    notify(
                      'Demo only: use sample documents. Records are stored in this browser session; AI and authentication are simulated.',
                    )
                  }
                >
                  <HelpCircle size={17} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  type="button"
                  className="icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary"
                  aria-label="Notifications"
                  onClick={() => notify('You’re all caught up.')}
                >
                  <Bell size={17} />
                </Button>
              </>
            )}
            <span className="avatar grid size-9 shrink-0 place-items-center rounded-full bg-[#e4e9f3] text-xs font-semibold text-[#465b81] size-[30px]">
              {profileName
                .split(' ')
                .map((x) => x[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </span>
          </div>
        </header>
        <div
          className="@container/workspace mx-auto max-w-[1560px] min-w-0 px-[clamp(18px,3vw,40px)] pt-8 pb-14 max-[820px]:px-4 max-[820px]:pt-6 max-[820px]:pb-10 max-[520px]:px-3.5"
          key={org.id}
        >
          {children}
        </div>
      </main>
    </>
  )
}
