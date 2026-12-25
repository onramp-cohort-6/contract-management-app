import { today } from '@/lib/dates'
import { type Contract, type Status } from '@/lib/demo-models'

export function changeContractStatus(
  contract: Contract,
  requested: Status,
  actor: string,
  date = today(),
): Contract {
  const autoExpired =
    requested === 'Active' && Boolean(contract.expiry) && contract.expiry < date
  const status = autoExpired ? 'Expired' : requested

  return {
    ...contract,
    status,
    updated: date,
    history:
      status === contract.status
        ? contract.history
        : [
            ...contract.history,
            {
              from: contract.status,
              to: status,
              by: autoExpired ? 'System' : actor,
              date,
            },
          ],
  }
}
