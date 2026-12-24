import type { ContractRecord, ContractStatus } from '@pactly/contracts'
import type { ContractMetadata, Status } from '@/lib/demo-models'

export const statusLabels = {
  draft: 'Draft',
  active: 'Active',
  expired: 'Expired',
  terminated: 'Terminated',
} as const satisfies Record<ContractStatus, Status>

// Group digits as text because large amounts lose precision as numbers.
function formatAmount(value: string | null) {
  const [whole, fraction] = (value ?? '').split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',')
  return fraction ? `${grouped}.${fraction.padEnd(2, '0')}` : grouped
}

export function contractDetails(contract: ContractRecord): ContractMetadata {
  return {
    title: contract.title,
    counterparty: contract.counterparty,
    status: statusLabels[contract.status],
    effective: contract.effectiveDate ?? '',
    expiry: contract.expiryDate ?? '',
    value: formatAmount(contract.value),
    currency: contract.currency ?? '',
    payment: contract.paymentTerms ?? '',
    renewal: contract.renewalTerms ?? '',
    tags: contract.tags,
    notes: contract.notes ?? '',
  }
}
