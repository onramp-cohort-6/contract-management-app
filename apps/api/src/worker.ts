import { createDatabase } from '@pactly/database'
import { Worker } from 'bullmq'
import {
  createContractUploads,
  startUploadCleanup,
} from './contracts/uploads.js'
import { readEnv } from './config/env.js'
import { redisConnection } from './config/redis.js'
import { readStorageEnv } from './config/storage-env.js'
import {
  localSmokeConnection,
  SMOKE_JOB,
  SMOKE_QUEUE,
  type SmokeResult,
} from './queue.js'
import { createStorage } from './storage/storage-service.js'
import { startExtractionWorker } from './templates/extraction-queue.js'
import { createExtractionService } from './templates/extraction-service.js'

// The ping job checks a local setup. Production and remote Redis skip it.
function startSmokeWorker() {
  let connection
  try {
    connection = localSmokeConnection()
  } catch {
    return undefined
  }
  const worker = new Worker<Record<string, never>, SmokeResult>(
    SMOKE_QUEUE,
    async (job) => {
      if (job.name !== SMOKE_JOB) throw new Error('Unknown infrastructure job')
      return { status: 'ok' }
    },
    {
      connection: { ...connection, maxRetriesPerRequest: null },
      concurrency: 1,
    },
  )
  worker.on('error', () => process.stderr.write('Worker error\n'))
  return worker
}

const env = readEnv()
const storage = createStorage(readStorageEnv())
const db = createDatabase(env.DATABASE_URL)
const extraction = startExtractionWorker(
  redisConnection(env.REDIS_URL),
  createExtractionService(db, storage),
)
const cleanup = startUploadCleanup(createContractUploads(db, storage))
const smoke = startSmokeWorker()
void Promise.all([extraction.ready(), smoke?.waitUntilReady()]).then(
  () => process.stdout.write('Pactly worker ready\n'),
  () => process.stderr.write('Could not start the worker\n'),
)

let closing = false
async function close() {
  if (closing) return
  closing = true
  try {
    await Promise.all([extraction.close(), cleanup.close(), smoke?.close()])
  } finally {
    storage.close()
    await db.$disconnect()
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void close().catch(() => {
      process.exitCode = 1
    })
  })
}
