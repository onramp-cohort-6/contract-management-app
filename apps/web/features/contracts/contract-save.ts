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

export function saveContractDraft(
  session: DemoSession,
  orgId: string,
  draft: ContractDraft,
): DemoSession {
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

export async function saveContractDocument(
  file: File | undefined,
  submit: (uploadedKey?: string) => boolean | Promise<boolean>,
  storage: {
    stage: () => string
    save: (file: File, key: string) => Promise<unknown>
    finish: (key: string, saved: boolean) => Promise<void>
  },
) {
  let key: string | undefined
  let saved = false
  try {
    if (file) {
      key = storage.stage()
      await storage.save(file, key)
    }
    saved = await submit(key)
  } finally {
    if (key) await storage.finish(key, saved)
  }
}
