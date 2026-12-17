import { createDatabase } from '@pactly/database'
import { Redis } from 'ioredis'
import { createApp } from './app.js'
import { readEnv } from './config/env.js'
import { redisConnection } from './config/redis.js'

const env = readEnv()
const db = createDatabase(env.DATABASE_URL)
const redis = new Redis({
  ...redisConnection(env.REDIS_URL),
  maxRetriesPerRequest: 1,
  commandTimeout: 3000,
  enableOfflineQueue: false,
})
redis.on('error', () => {
  /* Readiness reflects connection errors without exposing credentials. */
})
const app = createApp(async () => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const checks = Promise.all([db.$queryRaw`SELECT 1`, redis.ping()]).then(
      ([, pong]) => pong === 'PONG',
    )
    return await Promise.race([
      checks,
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 3000)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
})
const server = app.listen(env.API_PORT, '127.0.0.1')
server.once('listening', () =>
  process.stdout.write(`Pactly API on port ${env.API_PORT}\n`),
)
server.once('error', () => {
  process.stderr.write(`Could not listen on API port ${env.API_PORT}\n`)
  process.exitCode = 1
  void shutdown().catch(reportShutdownError)
})

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  await new Promise<void>((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
  redis.disconnect()
  await db.$disconnect()
}

function reportShutdownError() {
  process.stderr.write('Could not shut down the API cleanly\n')
  process.exitCode = 1
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void shutdown().catch(reportShutdownError)
  })
}
