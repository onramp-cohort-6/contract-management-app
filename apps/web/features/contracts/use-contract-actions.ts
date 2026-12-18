'use client'

import {
  useNotification,
  useWorkspace,
} from '@/features/workspace/workspace-provider'
import { downloadDocument } from '@/lib/demo-documents'
import type { Contract, Status } from '@/lib/demo-models'
import {
  activeWorkspaceContract,
  applyContractDetailPatch,
  matchesDocument,
  removeContract,
  saveContractDraft,
  updateContractDetails,
  type ContractDetailPatch,
  type ContractDraft,
} from './contract-save'
import { changeContractStatus } from './contract-status'

export function useContractActions() {
  const { organization, updateOrganization, persistSession, session } =
    useWorkspace()
  const notify = useNotification()

  function completeProcessing(contract: Contract, delay: number) {
    // The demo processing can finish after navigation, in the workspace that started it.
    setTimeout(
      () =>
        updateOrganization(({ contracts }) => ({
          contracts: contracts.map((current) =>
            current.id === contract.id &&
            current.processing === 'Processing' &&
            matchesDocument(current, contract)
              ? { ...current, processing: 'Completed' }
              : current,
          ),
        })),
      delay,
    )
  }

  function updateDetails(
    contract: Contract,
    update: (current: Contract, actor: string) => Contract,
  ) {
    try {
      persistSession((session) =>
        updateContractDetails(session, organization.id, contract, (current) =>
          update(current, session.profileName),
        ),
      )
      return true
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : 'The contract could not be updated.',
      )
      return false
    }
  }

  return {
    save(contract: ContractDraft) {
      const previous = contract.originalDocument
      persistSession((current) =>
        saveContractDraft(current, organization.id, contract),
      )
      notify(previous ? 'Contract updated' : 'Contract added')
      if (
        contract.processing === 'Processing' &&
        !matchesDocument(contract, previous ?? {})
      ) {
        completeProcessing(contract, 1500)
      }
    },
    patch(contract: Contract, fields: ContractDetailPatch) {
      return updateDetails(contract, (current, actor) =>
        applyContractDetailPatch(current, fields, actor),
      )
    },
    process(contract: Contract) {
      const started = updateDetails(contract, (current) => {
        if (
          !current.text.trim() ||
          (current.processing !== 'Pending' && current.processing !== 'Failed')
        ) {
          throw new Error('This document is unavailable for processing.')
        }
        return { ...current, processing: 'Processing', summaryGenerated: false }
      })
      if (started) completeProcessing(contract, 900)
    },
    setStatus(contract: Contract, status: Status) {
      const saved = updateDetails(contract, (current, actor) => {
        if (current.status !== contract.status) {
          throw new Error(
            'This contract status has changed. Reopen the confirmation.',
          )
        }
        return changeContractStatus(current, status, actor)
      })
      if (saved) notify('Contract status updated')
    },
    remove(contract: Contract) {
      try {
        persistSession((current) =>
          removeContract(current, organization.id, contract),
        )
        notify('Contract deleted')
      } catch (error) {
        notify(
          error instanceof Error
            ? error.message
            : 'The contract could not be deleted.',
        )
      }
    },
    download(contract: Contract) {
      const current = activeWorkspaceContract(session, contract.id)
      if (!current || !matchesDocument(current, contract)) {
        notify(
          'This contract document is unavailable in the current workspace.',
        )
        return
      }
      void downloadDocument(current, current.title)
        .then(() =>
          notify(
            current.documentKey ? 'PDF downloaded' : 'Document text downloaded',
          ),
        )
        .catch((error) =>
          notify(error instanceof Error ? error.message : 'Download failed'),
        )
    },
  }
}
