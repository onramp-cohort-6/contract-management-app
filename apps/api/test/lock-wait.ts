import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import type { Database } from '@pactly/database'

export async function waitForBlockedTransaction(
  db: Database,
  blockerPid: number,
) {
  for (let i = 0; i < 100; i++) {
    const [activity] = await db.$queryRaw<{ blocked: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity
        WHERE wait_event_type = 'Lock'
          AND ${blockerPid}::int = ANY (pg_blocking_pids(pid))
      ) AS blocked
    `
    if (activity.blocked) return
    await delay(20)
  }
  assert.fail('Expected a transaction to wait on the fixture connection')
}
