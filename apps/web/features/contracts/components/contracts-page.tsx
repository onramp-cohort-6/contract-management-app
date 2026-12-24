'use client'

import type { Contract } from '@/lib/demo-data'
import {
  filterContracts,
  PAGE_SIZE,
  type ContractQuery,
} from '../contract-query'
import { ContractLibraryView } from './contract-library-view'

export function ContractsPage({
  contracts,
  query,
  onAdd,
  onEdit,
  onDelete,
  canEdit,
  owner,
  ...actions
}: {
  contracts: Contract[]
  query: ContractQuery
  onChange: (patch: Partial<ContractQuery>, replace?: boolean) => void
  onClear: () => void
  onAdd: () => void
  onOpen: (id: string) => void
  onEdit: (c: Contract) => void
  onDownload: (c: Contract) => void
  onDelete: (c: Contract) => void
  canEdit: boolean
  owner: boolean
}) {
  const filtered = filterContracts(contracts, query)
  const page = Math.min(
    query.page,
    Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
  )
  return (
    <ContractLibraryView
      rows={filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
      total={filtered.length}
      libraryEmpty={!contracts.length}
      libraryCount={contracts.length}
      tags={[...new Set(contracts.flatMap((c) => c.tags))].sort()}
      query={query}
      onAdd={canEdit ? onAdd : undefined}
      onEdit={canEdit ? onEdit : undefined}
      onDelete={owner ? onDelete : undefined}
      {...actions}
    />
  )
}
