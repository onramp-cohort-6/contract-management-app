import type { DemoSession } from '@/features/workspace/demo-session'
import type { Contract } from '@/lib/demo-models'
import { changeContractStatus } from './contract-status'

type DocumentRevision = Pick<Contract, 'documentKey' | 'documentVersion'>

export type ContractDraft = Contract & { originalDocument?: DocumentRevision }

export function matchesDocument(
  current: DocumentRevision,
  original: DocumentRevision,
) {
  return (
    current.documentKey === original.documentKey &&
    (current.documentVersion ?? 0) === (original.documentVersion ?? 0)
  )
}

export function assertDemoContractAccess(
  session: DemoSession,
  orgId: string,
  action: 'edit' | 'delete',
) {
  if (
    !session.authenticated ||
    session.orgId !== orgId ||
    !session.accessibleOrgIds.includes(orgId) ||
    session.role === 'Viewer' ||
    (action === 'delete' && session.role !== 'Owner')
  ) {
    throw new Error(
      `Your current demo role cannot ${action} contracts in this workspace.`,
    )
  }
}

export function saveContractDraft(
  session: DemoSession,
  orgId: string,
  draft: ContractDraft,
): DemoSession {
  assertDemoContractAccess(session, orgId, 'edit')
  const org = session.organizations.find(({ id }) => id === orgId)
  const { originalDocument, ...contract } = draft
  const current = org?.contracts.find(({ id }) => id === contract.id)
  if (
    !org ||
    (originalDocument
      ? !current || !matchesDocument(current, originalDocument)
      : current)
  ) {
    throw new Error(
      'This contract has changed. Reopen it before saving your changes.',
    )
  }

  const next = changeContractStatus(
    {
      ...contract,
      status: current?.status ?? contract.status,
      history: current?.history ?? contract.history,
      tags: [
        ...new Set(contract.tags.map((tag) => tag.trim()).filter(Boolean)),
      ],
      ...(current && matchesDocument(current, contract)
        ? {
            processing: current.processing,
            summaryGenerated: current.summaryGenerated,
          }
        : {}),
    },
    contract.status,
    session.profileName,
  )
  const pending = new Set(session.pendingPdfDeletes)
  if (next.documentKey) pending.delete(next.documentKey)
  if (current?.documentKey && current.documentKey !== next.documentKey) {
    pending.add(current.documentKey)
  }

  return {
    ...session,
    pendingPdfDeletes: [...pending],
    organizations: session.organizations.map((item) =>
      item.id === orgId
        ? {
            ...item,
            contracts: current
              ? item.contracts.map((record) =>
                  record.id === next.id ? next : record,
                )
              : [next, ...item.contracts],
          }
        : item,
    ),
  }
}

export function removeContract(
  session: DemoSession,
  orgId: string,
  contract: Contract,
): DemoSession {
  assertDemoContractAccess(session, orgId, 'delete')
  const org = session.organizations.find(({ id }) => id === orgId)
  const current = org?.contracts.find(({ id }) => id === contract.id)
  if (!current || !matchesDocument(current, contract)) {
    throw new Error('This contract has changed. Reopen it before deleting it.')
  }

  const pending = new Set(session.pendingPdfDeletes)
  if (current.documentKey) pending.add(current.documentKey)
  return {
    ...session,
    pendingPdfDeletes: [...pending],
    organizations: session.organizations.map((item) =>
      item.id === orgId
        ? {
            ...item,
            contracts: item.contracts.filter(({ id }) => id !== current.id),
          }
        : item,
    ),
  }
}

export async function saveContractDocument(
  file: File | undefined,
  submit: (uploadedKey?: string) => void | Promise<void>,
  storage: {
    stage: () => string
    save: (file: File, key: string) => Promise<unknown>
  },
) {
  let key: string | undefined
  if (file) {
    key = storage.stage()
    await storage.save(file, key)
  }
  await submit(key)
}
