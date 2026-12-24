import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveContractStatus, utcToday } from '../src/contracts/status.js'

test('only active contracts past their expiry date expire on save', () => {
  const today = '2027-10-02'
  const resolve = (
    status: Parameters<typeof resolveContractStatus>[0],
    expiryDate: string | null,
  ) => resolveContractStatus(status, expiryDate, today)

  assert.deepEqual(resolve('active', '2027-10-01'), {
    status: 'expired',
    expiredBySystem: true,
  })
  for (const expiryDate of [today, '2027-10-03', null])
    assert.deepEqual(resolve('active', expiryDate), {
      status: 'active',
      expiredBySystem: false,
    })
  for (const status of ['draft', 'expired', 'terminated'] as const)
    assert.deepEqual(resolve(status, '2027-10-01'), {
      status,
      expiredBySystem: false,
    })
})

test('today is the UTC calendar date', () => {
  assert.equal(utcToday(new Date('2027-10-01T23:30:00-02:00')), '2027-10-02')
  assert.equal(utcToday(new Date('2027-10-02T01:30:00+03:00')), '2027-10-01')
})
