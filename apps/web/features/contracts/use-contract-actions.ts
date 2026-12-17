'use client'

import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { deletePdf, downloadDocument } from '@/lib/demo-documents'
import type { Contract, Status } from '@/lib/demo-models'
import { changeContractStatus } from './contract-status'

export function useContractActions() {
  const { organization, updateOrganization, session } = useWorkspace()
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
          current.documentVersion === contract.documentVersion
            ? { ...current, processing: 'Completed' }
            : current,
        ),
      delay,
    )
  }

  function removePdf(key: string | undefined) {
    if (key)
      void deletePdf(key).catch(() =>
        notify('The local PDF could not be removed.'),
      )
  }

  return {
    save(contract: Contract) {
      const previous = organization.contracts.find(
        (record) => record.id === contract.id,
      )
      const next = changeContractStatus(
        {
          ...contract,
          status: previous?.status ?? contract.status,
          tags: [
            ...new Set(contract.tags.map((tag) => tag.trim()).filter(Boolean)),
          ],
        },
        contract.status,
        session.profileName,
      )

      if (previous) {
        update(contract.id, (current) =>
          current.documentVersion === next.documentVersion
            ? {
                ...next,
                processing: current.processing,
                summaryGenerated: current.summaryGenerated,
              }
            : next,
        )
      } else {
        updateOrganization(({ contracts }) => ({
          contracts: [next, ...contracts],
        }))
      }
      notify(previous ? 'Contract updated' : 'Contract added')
      if (previous?.documentKey !== next.documentKey)
        removePdf(previous?.documentKey)
      if (
        next.processing === 'Processing' &&
        next.documentVersion !== previous?.documentVersion
      ) {
        completeProcessing(next, 1500)
      }
    },
    patch(contract: Contract, fields: Partial<Contract>) {
      update(contract.id, (current) =>
        current.documentVersion === contract.documentVersion
          ? { ...current, ...fields }
          : current,
      )
    },
    process(contract: Contract) {
      update(contract.id, (current) => ({
        ...current,
        processing: 'Processing',
        summaryGenerated: false,
      }))
      completeProcessing(contract, 900)
    },
    setStatus(contract: Contract, status: Status) {
      update(contract.id, (current) =>
        changeContractStatus(current, status, session.profileName),
      )
      notify('Contract status updated')
    },
    remove(contract: Contract) {
      updateOrganization(({ contracts }) => ({
        contracts: contracts.filter((record) => record.id !== contract.id),
      }))
      notify('Contract deleted')
      removePdf(contract.documentKey)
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
