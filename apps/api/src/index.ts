import { createMailer } from './mailer.js'
import { createDatabase } from '@pactly/database'
import { Redis } from 'ioredis'
import { createApp } from './app.js'
import { readAuthEnv, readEnv, readSmtpEnv } from './config/env.js'
import { createAuthRoutes } from './auth/router.js'
import { createRegistrationMailer } from './auth/registration-mail.js'
import { createRegistrationService } from './auth/registration-service.js'
import { createSessionService } from './auth/session-service.js'
import { createContractRouter } from './contracts/router.js'
import { createContractService } from './contracts/service.js'
import { createContractUploads } from './contracts/uploads.js'
import { createOrganizationRouter } from './organizations/router.js'
import { createInvitationService } from './organizations/invitation-service.js'
import { createOrganizationService } from './organizations/service.js'
import { readStorageEnv } from './config/storage-env.js'
import { createStorage } from './storage/storage-service.js'
import { createExtractionJobs } from './templates/extraction-queue.js'
import { createTemplateRouter } from './templates/router.js'
import { createTemplateService } from './templates/service.js'
import { redisConnection } from './config/redis.js'
import { installShutdown } from './shutdown.js'

// Only PDF files use storage, so the rest of the API starts without it.
function openStorage() {
  try {
    return createStorage(readStorageEnv())
  } catch (error) {
    // The message lists setting names, never their values.
    const reason = error instanceof Error ? error.message : 'Unknown error'
    process.stderr.write(`PDF storage is not available. ${reason}\n`)
    return undefined
  }
}

const env = readEnv()
const auth = readAuthEnv()
const smtp = readSmtpEnv()
const db = createDatabase(env.DATABASE_URL)
const sessions = createSessionService(db, auth.key)
const registration = createRegistrationService(
  db,
  createRegistrationMailer(smtp),
)
const organizations = createOrganizationService(db)
const invitations = createInvitationService(db, createMailer(smtp))
const storage = openStorage()
const redis = new Redis({
  ...redisConnection(env.REDIS_URL),
  maxRetriesPerRequest: 1,
  commandTimeout: 3000,
  enableOfflineQueue: false,
})
redis.on('error', () => {
  /* Readiness reflects connection errors without exposing credentials. */
})
const extractionJobs = createExtractionJobs(redisConnection(env.REDIS_URL))
const app = createApp(
  async () => {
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
  },
  createAuthRoutes(sessions, auth, registration, invitations),
  createOrganizationRouter(
    organizations,
    sessions,
    invitations,
    createContractRouter(
      organizations,
      createContractService(db),
      createContractUploads(db, storage),
    ),
    createTemplateRouter(
      organizations,
      createTemplateService(db, storage, extractionJobs),
    ),
  ),
)
const server = app.listen(env.API_PORT, '127.0.0.1')
const shutdown = installShutdown(
  server,
  () => {
    redis.disconnect()
    storage?.close()
  },
  async () => {
    await Promise.all([extractionJobs.close(), db.$disconnect()])
  },
)
server.once('listening', () =>
  process.stdout.write(`Pactly API on port ${env.API_PORT}\n`),
)
server.once('error', () => {
  process.stderr.write(`Could not listen on API port ${env.API_PORT}\n`)
  process.exitCode = 1
  void shutdown()
})
