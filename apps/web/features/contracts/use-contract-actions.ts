'use client'

import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { downloadDocument } from '@/lib/demo-documents'
import type { Contract, Status } from '@/lib/demo-models'
import {
  matchesDocument,
  saveContractDraft,
  type ContractDraft,
} from './contract-save'
import { changeContractStatus } from './contract-status'

export function useContractActions() {
  const {
    organization,
    updateOrganization,
    persistSession,
    discardPdf,
    session,
  } = useWorkspace()
  const notify = useNotification()

  function update(id: string, replace: (current: Contract) => Contract) {
    updateOrganization(({ contracts }) => ({
      contracts: contracts.map((record) =>
        record.id === id ? replace(record) : record,
      ),
    }))
  }

  function completeProcessing(contract: Contract, delay: number) {
    // The demo processing can finish after navigation, in the workspace that started it.
    setTimeout(
      () =>
        update(contract.id, (current) =>
          current.processing === 'Processing' &&
          matchesDocument(current, contract)
            ? { ...current, processing: 'Completed' }
            : current,
        ),
      delay,
    )
  }

  function removePdf(key: string | undefined) {
    if (key)
      void discardPdf(key).then((deleted) => {
        if (!deleted)
          notify(
            'The local PDF could not be removed. Cleanup will retry when the workspace reloads.',
          )
      })
  }

  return {
    save(contract: ContractDraft) {
      const previous = contract.originalDocument
      persistSession((current) =>
        saveContractDraft(current, organization.id, contract),
      )
      notify(previous ? 'Contract updated' : 'Contract added')
      if (previous?.documentKey !== contract.documentKey)
        removePdf(previous?.documentKey)
      if (
        contract.processing === 'Processing' &&
        !matchesDocument(contract, previous ?? {})
      ) {
        completeProcessing(contract, 1500)
      }
    },
    patch(contract: Contract, fields: Partial<Contract>) {
      update(contract.id, (current) =>
        matchesDocument(current, contract)
          ? { ...current, ...fields }
          : current,
      )
    },
    process(contract: Contract) {
      update(contract.id, (current) =>
        matchesDocument(current, contract)
          ? { ...current, processing: 'Processing', summaryGenerated: false }
          : current,
      )
      completeProcessing(contract, 900)
    },
    setStatus(contract: Contract, status: Status) {
      update(contract.id, (current) =>
        changeContractStatus(current, status, session.profileName),
      )
      notify('Contract status updated')
    },
    remove(contract: Contract) {
      try {
        persistSession((current) => {
          const org = current.organizations.find(
            ({ id }) => id === organization.id,
          )
          const record = org?.contracts.find(({ id }) => id === contract.id)
          if (!record || !matchesDocument(record, contract)) {
            throw new Error(
              'This contract has changed. Reopen it before deleting it.',
            )
          }
          return {
            ...current,
            pendingPdfDeletes: record.documentKey
              ? [
                  ...new Set([
                    ...(current.pendingPdfDeletes ?? []),
                    record.documentKey,
                  ]),
                ]
              : current.pendingPdfDeletes,
            organizations: current.organizations.map((item) =>
              item.id === organization.id
                ? {
                    ...item,
                    contracts: item.contracts.filter(
                      ({ id }) => id !== record.id,
                    ),
                  }
                : item,
            ),
          }
        })
        notify('Contract deleted')
        removePdf(contract.documentKey)
      } catch (error) {
        notify(
          error instanceof Error
            ? error.message
            : 'The contract could not be deleted.',
        )
      }
    },
    download(contract: Contract) {
      void downloadDocument(contract, contract.title)
        .then(() =>
          notify(
            contract.documentKey
              ? 'PDF downloaded'
              : 'Document text downloaded',
          ),
        )
        .catch((error) =>
          notify(error instanceof Error ? error.message : 'Download failed'),
        )
    },
  }
}
