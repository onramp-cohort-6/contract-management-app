import { Worker } from 'bullmq'
import {
  localSmokeConnection,
  SMOKE_JOB,
  SMOKE_QUEUE,
  type SmokeResult,
} from './queue.js'

const connection = { ...localSmokeConnection(), maxRetriesPerRequest: null }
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
