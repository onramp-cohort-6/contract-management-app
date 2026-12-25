import { Suspense, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { BookOpen, Building2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { OrganizationSummary } from '@pactly/contracts'
import type {
  AccountSnapshot,
  AccountRequest,
} from '@/features/auth/session-client'
import type { WorkspacePage } from '../workspace-pages'
import { AccountDashboard } from './account-dashboard'
import { WorkspaceEmptyState } from './workspace-empty-state'
import { AccountContractManager } from '@/features/contracts/components/account-contract-manager'
import { AccountQueryProvider } from '@/components/account-query-provider'
import { ContractDetailSkeleton } from '@/features/contracts/components/contract-detail-skeleton'
import { ContractLibrarySkeleton } from '@/features/contracts/components/contract-library-skeleton'
import { AccountMembers } from '@/features/members/components/account-members'
import { AccountSettings } from '@/features/settings/components/account-settings'
import { SettingsSkeleton } from '@/features/settings/components/settings-skeleton'
const deferred = {
  Templates: {
    title: 'Template library is unavailable',
    description:
      'Templates and document previews are not connected to account workspaces yet.',
    Icon: BookOpen,
  },
}

export function AccountWorkspaceRoutes({
  account,
  current,
  section,
  contractId,
  unavailable,
  request,
  reconcile,
  revalidatingAccess,
  onOrganizationSaved,
  isCurrent,
  isAccountCurrent,
  apiOrigin,
  openCreate,
  createLabel,
  acceptAction,
}: {
  account: AccountSnapshot
  current: OrganizationSummary
  section: WorkspacePage
  contractId?: string
  unavailable: boolean
  request: AccountRequest
  reconcile: (showLoading?: boolean, organizationId?: string) => Promise<void>
  revalidatingAccess: boolean
  isCurrent: () => boolean
  isAccountCurrent: () => boolean
  onOrganizationSaved: (organization: OrganizationSummary) => void
  apiOrigin: string
  openCreate: () => void
  createLabel: string
  acceptAction: ReactNode
}) {
  const router = useRouter()
  const deferredSection = section === 'Templates' ? deferred[section] : null
  const scope = {
    userId: account.user.id,
    revision: account.revision,
    organizationId: current.id,
  }
  return (
    <AccountQueryProvider key={JSON.stringify([scope, current.role])}>
      {section === 'Dashboard' ? (
        <AccountDashboard
          organization={current}
          onCreate={openCreate}
          createLabel={createLabel}
          acceptAction={acceptAction}
        />
      ) : section === 'Members' ? (
        <AccountMembers
          scope={scope}
          isCurrent={isCurrent}
          isAccountCurrent={isAccountCurrent}
          owner={current.role === 'owner'}
          request={request}
          reconcile={(showLoading) => reconcile(showLoading, current.id)}
          revalidatingAccess={revalidatingAccess}
          attemptKey={`pactly:invitation-attempt:${apiOrigin}:${account.user.id}:${current.id}`}
          acceptAction={acceptAction}
        />
      ) : section === 'Settings' ? (
        <Suspense fallback={<SettingsSkeleton />}>
          <AccountSettings
            isCurrent={isCurrent}
            isAccountCurrent={isAccountCurrent}
            onSaved={onOrganizationSaved}
            key={current.id}
            organization={current}
            name={account.user.name}
            email={account.user.email}
            request={request}
            reconcile={reconcile}
          />
        </Suspense>
      ) : unavailable ? (
        <Card>
          <WorkspaceEmptyState
            icon={<Building2 aria-hidden="true" />}
            title="Workspace unavailable"
            description="This link requires access to a workspace you cannot open."
            action={
              <Button onClick={() => router.push('/dashboard')}>
                Back to dashboard
              </Button>
            }
            className="py-12"
          />
        </Card>
      ) : section === 'Contracts' ? (
        <Suspense
          fallback={
            contractId ? (
              <ContractDetailSkeleton />
            ) : (
              <ContractLibrarySkeleton />
            )
          }
        >
          <AccountQueryProvider key={contractId ?? 'library'}>
            <AccountContractManager
              key={contractId ?? 'library'}
              scope={scope}
              role={current.role}
              intentKey={`pactly:contract-creation:${apiOrigin}:${account.user.id}:${current.id}`}
              contractId={contractId}
              request={request}
              reconcile={reconcile}
            />
          </AccountQueryProvider>
        </Suspense>
      ) : (
        deferredSection && (
          <section className="mx-auto w-full max-w-[1100px] space-y-5">
            <h1>{section}</h1>
            <Card>
              <WorkspaceEmptyState
                icon={<deferredSection.Icon aria-hidden="true" />}
                title={deferredSection.title}
                description={deferredSection.description}
                action={
                  <Button
                    variant="outline"
                    onClick={() => router.push('/dashboard')}
                  >
                    Back to dashboard
                  </Button>
                }
                className="py-12"
              />
            </Card>
          </section>
        )
      )}
    </AccountQueryProvider>
  )
}
