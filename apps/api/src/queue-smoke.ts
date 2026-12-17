import { Queue, QueueEvents } from 'bullmq'
import { readQueueEnv } from './config/env.js'
import { redisConnection } from './config/redis.js'
import { SMOKE_JOB, SMOKE_QUEUE, type SmokeResult } from './queue.js'

const { NODE_ENV, REDIS_URL } = readQueueEnv()
if (NODE_ENV === 'production')
  throw new Error('Infrastructure smoke jobs are local-only')
const connection = {
  ...redisConnection(REDIS_URL),
  commandTimeout: 4000,
  retryStrategy: () => null,
}
const queue = new Queue<Record<string, never>, SmokeResult>(SMOKE_QUEUE, {
  connection: { ...connection, maxRetriesPerRequest: 1 },
})
const events = new QueueEvents(SMOKE_QUEUE, {
  connection: { ...connection, maxRetriesPerRequest: null },
  blockingTimeout: 1000,
})
queue.on('error', () => process.stderr.write('Queue connection error\n'))
events.on('error', () =>
  process.stderr.write('Queue events connection error\n'),
)
try {
  // Let both initializations finish before closing either connection.
  const connections = await Promise.allSettled([
    queue.waitUntilReady(),
    events.waitUntilReady(),
  ])
  if (connections.some(({ status }) => status === 'rejected')) {
    throw new Error('Could not initialize queue connections')
  }
  const job = await queue.add(
    SMOKE_JOB,
    {},
    {
      removeOnComplete: { age: 60, count: 20 },
      removeOnFail: { age: 3600, count: 20 },
    },
  )
  const result = await job.waitUntilFinished(events, 10_000)
  if (result?.status !== 'ok') throw new Error('Unexpected worker response')
  process.stdout.write('Queue smoke test passed\n')
} catch {
  process.stderr.write(
    'Queue smoke test failed; check Redis and start the worker.\n',
  )
  process.exitCode = 1
} finally {
  await Promise.allSettled([events.close(), queue.close()])
}
