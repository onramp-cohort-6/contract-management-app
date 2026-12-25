import type { ContractRecord, ContractSummary } from '@pactly/contracts'
export type ContractActions = {
  add?: () => void
  edit?: (record: Pick<ContractSummary, 'id'> | ContractRecord) => void
  remove?: (record: Pick<ContractSummary, 'id' | 'version'>) => void
  status?: (record: ContractSummary, status: 'active' | 'terminated') => void
}
