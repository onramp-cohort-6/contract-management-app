import type {
  ContractRecord,
  ContractSummary,
  RichText,
} from '@pactly/contracts'
export type ContractActions = {
  editDocument?: (record: ContractRecord, content: RichText | null) => void
  add?: () => void
  edit?: (record: Pick<ContractSummary, 'id'> | ContractRecord) => void
  remove?: (record: Pick<ContractSummary, 'id' | 'version' | 'title'>) => void
  status?: (record: ContractSummary, status: 'active' | 'terminated') => void
}
