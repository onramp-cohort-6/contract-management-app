import { randomUUID } from 'node:crypto'
import type { Job, Queue } from 'bullmq'
import { readQueueEnv } from './config/env.js'
import { redisConnection } from './config/redis.js'

export const SMOKE_QUEUE = 'pactly-infrastructure-smoke'
export const SMOKE_JOB = 'ping'

export type SmokeResult = { status: 'ok' }

export function localSmokeConnection(source: NodeJS.ProcessEnv = process.env) {
  const { NODE_ENV, REDIS_URL } = readQueueEnv(source)
  if (NODE_ENV === 'production') {
    throw new Error('Infrastructure smoke jobs are local-only')
  }

  const connection = redisConnection(REDIS_URL)
  if (
    !['127.0.0.1', '::1', 'localhost'].includes(
      connection.host?.toLowerCase() ?? '',
    )
  ) {
    throw new Error(
      'Infrastructure smoke jobs require a loopback Redis endpoint',
    )
  }
  return connection
}

type SmokeJob = Pick<
  Job<Record<string, never>, SmokeResult>,
  'waitUntilFinished'
>
type SmokeQueue = Pick<Queue<Record<string, never>, SmokeResult>, 'remove'> & {
  add: (
    ...args: Parameters<Queue<Record<string, never>, SmokeResult>['add']>
  ) => Promise<SmokeJob>
}

export async function runSmokeJob(
  queue: SmokeQueue,
  wait: (job: SmokeJob) => Promise<SmokeResult>,
) {
  const jobId = randomUUID()
  try {
    const job = await queue.add(
      SMOKE_JOB,
      {},
      {
        jobId,
        removeOnComplete: { age: 60, count: 20 },
        removeOnFail: { age: 3600, count: 20 },
      },
    )
    const result = await wait(job)
    if (result?.status !== 'ok') throw new Error('Unexpected worker response')
  } catch (error) {
    // BullMQ leaves locked jobs in place. The retention settings still apply.
    await queue.remove(jobId, { removeChildren: false }).catch(() => undefined)
    throw error
  }
}
