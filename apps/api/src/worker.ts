import { Worker } from 'bullmq'
import { readQueueEnv } from './config/env.js'
import { redisConnection } from './config/redis.js'
import { SMOKE_JOB, SMOKE_QUEUE, type SmokeResult } from './queue.js'

const { NODE_ENV, REDIS_URL } = readQueueEnv()
if (NODE_ENV === 'production')
  throw new Error('Infrastructure smoke worker is local-only')
const connection = { ...redisConnection(REDIS_URL), maxRetriesPerRequest: null }
const worker = new Worker<Record<string, never>, SmokeResult>(
  SMOKE_QUEUE,
  async (job) => {
    if (job.name !== SMOKE_JOB) throw new Error('Unknown infrastructure job')
    return { status: 'ok' }
  },
  { connection, concurrency: 1 },
)
worker.on('error', () => process.stderr.write('Worker error\n'))
worker.on('ready', () =>
  process.stdout.write('Pactly infrastructure worker ready\n'),
)
let closing = false
async function close() {
  if (closing) return
  closing = true
  await worker.close()
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void close().catch(() => {
      process.exitCode = 1
    })
  })
}
