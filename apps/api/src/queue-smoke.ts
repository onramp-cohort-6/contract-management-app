import { Queue, QueueEvents } from 'bullmq'
import {
  localSmokeConnection,
  runSmokeJob,
  SMOKE_QUEUE,
  type SmokeResult,
} from './queue.js'

const connection = {
  ...localSmokeConnection(),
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
  await runSmokeJob(queue, (job) => job.waitUntilFinished(events, 10_000))
  process.stdout.write('Queue smoke test passed\n')
} catch {
  process.stderr.write(
    'Queue smoke test failed; check Redis and start the worker.\n',
  )
  process.exitCode = 1
} finally {
  await Promise.allSettled([events.close(), queue.close()])
}
