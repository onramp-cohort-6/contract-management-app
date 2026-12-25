import type { Contract, Status } from '@/lib/demo-models'
import { upcomingExpiry } from '@/features/contracts/contract-query'
const STATUS_COLORS: { label: Status; color: string }[] = [
  { label: 'Active', color: '#2c9670' },
  { label: 'Draft', color: '#a0acbf' },
  { label: 'Expired', color: '#d9a04d' },
  { label: 'Terminated', color: '#ce7480' },
]

export function contractOverview(contracts: Contract[]) {
  const distribution = STATUS_COLORS.map(({ label, color }) => ({
    label,
    color,
    count: contracts.filter((contract) => contract.status === label).length,
  }))

  const upcoming = contracts
    .flatMap((contract) => {
      const days = upcomingExpiry(contract)
      return days === null ? [] : [{ contract, days }]
    })
    .sort(
      (a, b) =>
        a.days - b.days || a.contract.expiry.localeCompare(b.contract.expiry),
    )

  const total = contracts.length
  let offset = 0
  const segments = distribution.flatMap(({ count, color }) => {
    if (!count || !total) return []
    const start = offset
    offset += (count / total) * 100
    return [`${color} ${start}% ${offset}%`]
  })

  return { distribution, upcoming, total, segments }
}
