import type { ContractRecord } from '@pactly/contracts'
import { contractDetails } from '../account-contracts'
import { ContractDetailsCard } from './contract-details-card'

export function AccountContractOverview({
  contract,
}: {
  contract: ContractRecord
}) {
  return <ContractDetailsCard contract={contractDetails(contract)} />
}
