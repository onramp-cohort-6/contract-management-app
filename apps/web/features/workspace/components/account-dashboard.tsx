import Link from 'next/link'
import { ArrowRight, Plus, Settings, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import type { OrganizationSummary } from '@pactly/contracts'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { pageHeadingClass } from '@/components/layout-classes'

export function AccountDashboard({
  organization,
  onCreate,
  createLabel,
  acceptAction,
}: {
  organization: OrganizationSummary
  onCreate: () => void
  createLabel: string
  acceptAction: ReactNode
}) {
  const owner = organization.role === 'owner'
  return (
    <section className="mx-auto w-full max-w-[1100px]">
      <div className={pageHeadingClass}>
        <div className="max-w-xl space-y-1.5 [overflow-wrap:anywhere]">
          <h1>{organization.name}</h1>
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {organization.description ||
              'Manage access and settings for this workspace.'}
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 max-[375px]:grid sm:w-auto">
          {acceptAction}
          <Button onClick={onCreate}>
            <Plus size={16} aria-hidden="true" />
            {createLabel}
          </Button>
        </div>
      </div>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Workspace overview</CardTitle>
            <CardDescription>
              Manage the people and details associated with this organization.
            </CardDescription>
          </div>
        </CardHeader>
        <div className="divide-y divide-border border-t border-border">
          {[
            {
              href: '/members',
              label: 'Members',
              icon: Users,
              detail: owner
                ? 'Manage members, roles, and invitations.'
                : 'View the workspace roster.',
            },
            {
              href: '/settings',
              label: 'Settings',
              icon: Settings,
              detail: owner
                ? 'Edit organization details and view your profile.'
                : 'View organization details and your profile.',
            },
          ].map(({ href, label, icon: Icon, detail }) => (
            <Link
              key={href}
              href={href}
              className="group flex min-w-0 items-center gap-3 px-(--space-panel) py-4 outline-none hover:bg-muted/35 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block text-[13px] leading-relaxed text-muted-foreground">
                  {detail}
                </span>
              </span>
              <ArrowRight
                size={16}
                className="shrink-0 text-muted-foreground group-hover:text-primary"
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      </Card>
    </section>
  )
}
