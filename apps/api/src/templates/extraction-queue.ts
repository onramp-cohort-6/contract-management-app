import { Queue, UnrecoverableError, Worker } from 'bullmq'
import type { RedisOptions } from 'ioredis'
import { ExtractionError } from '../documents/pdf-text.js'
import type {
  createExtractionService,
  ExtractionTarget,
} from './extraction-service.js'

export const EXTRACTION_QUEUE = 'pactly-template-extraction'
type ExtractionQueue = Queue<ExtractionTarget, void, 'extract'>

function log(event: string, versionId?: string) {
  process.stderr.write(JSON.stringify({ event, versionId }) + '\n')
}

// Tests use their own queue name and shorter delays.
type QueueSettings = { name?: string; backoffMs?: number }

function openQueue(
  connection: RedisOptions,
  { name = EXTRACTION_QUEUE, backoffMs = 5000 }: QueueSettings,
): ExtractionQueue {
  const queue: ExtractionQueue = new Queue(name, {
    connection: { ...connection, maxRetriesPerRequest: 1 },
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: backoffMs },
      removeOnComplete: true,
      removeOnFail: { age: 24 * 3600 },
    },
  })
  queue.on('error', () => {
    /* The API and worker report their own connection problems. */
  })
  return queue
}

// The version ID is the job ID, so a version never has two jobs at once.
function add(queue: ExtractionQueue, target: ExtractionTarget) {
  return queue.add('extract', target, { jobId: target.versionId })
}

export function createExtractionJobs(
  connection: RedisOptions,
  settings: QueueSettings = {},
) {
  const queue = openQueue(connection, settings)
  return {
    // The version is already saved as pending. If Redis is unavailable, the
    // worker finds it later, so a lost job never fails the upload.
    enqueue(target: ExtractionTarget): void {
      void add(queue, target).catch(() =>
        log('template_extraction_enqueue_failed', target.versionId),
      )
    },

    // Forgets a finished job so its version can be queued again. BullMQ waits
    // for Redis without a limit, so bound it here.
    async reset({ versionId }: ExtractionTarget): Promise<void> {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          queue.remove(versionId),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Redis timeout')), 3000)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
    },

    close: () => queue.close(),
  }
}
export type ExtractionJobs = Pick<
  ReturnType<typeof createExtractionJobs>,
  'enqueue' | 'reset'
>

export function startExtractionWorker(
  connection: RedisOptions,
  service: ReturnType<typeof createExtractionService>,
  {
    recoveryIntervalMs = 30_000,
    ...settings
  }: QueueSettings & { recoveryIntervalMs?: number } = {},
) {
  const queue = openQueue(connection, settings)
  const worker = new Worker<ExtractionTarget, void, 'extract'>(
    queue.name,
    async (job) => {
      try {
        await service.process(job.data)
      } catch (error) {
        if (!(error instanceof ExtractionError)) throw error
        await service.fail(job.data, error)
        throw new UnrecoverableError(error.message)
      }
    },
    {
      connection: { ...connection, maxRetriesPerRequest: null },
      concurrency: 2,
    },
  )
  worker.on('error', () => log('template_extraction_worker_error'))
  // Covers exhausted attempts and jobs whose worker process kept stopping.
  worker.on('failed', (job) => {
    if (!job) return
    if (!job.finishedOn) {
      log('template_extraction_attempt_failed', job.data.versionId)
      return
    }
    log('template_extraction_failed', job.data.versionId)
    void service
      .fail(job.data)
      .catch(() => log('template_extraction_status_failed', job.data.versionId))
  })

  // Finds versions without a job: uploads made before this worker existed or
  // while Redis was unavailable, and jobs lost with Redis data.
  let recovering: Promise<void> | undefined
  async function recover() {
    try {
      for (const target of await service.unfinished()) {
        const state = await queue.getJobState(target.versionId)
        if (state === 'failed') await service.fail(target)
        else if (state === 'unknown') await add(queue, target)
      }
    } catch {
      log('template_extraction_recovery_failed')
    } finally {
      recovering = undefined
    }
  }
  const tick = () => {
    recovering ??= recover()
  }
  tick()
  const timer = setInterval(tick, recoveryIntervalMs)

  return {
    ready: () => worker.waitUntilReady(),
    async close() {
      clearInterval(timer)
      await worker.close()
      await recovering
      await queue.close()
    },
  }
}
