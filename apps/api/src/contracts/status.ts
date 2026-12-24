import type { ContractStatus } from '@pactly/contracts'

export function utcToday(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

// A contract stays active through its expiry date. ISO dates compare as strings.
export function resolveContractStatus(
  requested: ContractStatus,
  expiryDate: string | null,
  today: string,
): { status: ContractStatus; expiredBySystem: boolean } {
  const expiredBySystem =
    requested === 'active' && expiryDate !== null && expiryDate < today
  return { status: expiredBySystem ? 'expired' : requested, expiredBySystem }
}
