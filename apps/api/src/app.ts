import { randomUUID } from 'node:crypto'
import express, { type Express, type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import {
  healthResponseSchema,
  maxContractRequestBytes,
  readinessResponseSchema,
  apiErrorSchema,
} from '@pactly/contracts'
import type { AuthRoutes } from './auth/router.js'
import { HttpError } from './http-error.js'

export function createApp(
  checkReadiness: () => Promise<boolean>,
  auth?: AuthRoutes,
  organizations?: express.Router,
): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  if (auth) {
    const paths = organizations ? ['/auth', '/organizations'] : ['/auth']
    app.use(paths, auth.headers, auth.preflight)
  }
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests' },
    }),
  )
  // Contracts carry their agreement, so they need more than other requests.
  app.use(
    '/organizations/:organizationId/contracts',
    express.json({ limit: maxContractRequestBytes }),
  )
  app.use(express.json({ limit: '100kb' }))

  app.get('/health', (_req, res) => {
    res.json(healthResponseSchema.parse({ status: 'ok' }))
  })
  app.get('/ready', async (_req, res) => {
    const ready = await Promise.resolve()
      .then(checkReadiness)
      .catch(() => false)
    res.set('Cache-Control', 'no-store')
    res.status(ready ? 200 : 503).json(
      readinessResponseSchema.parse({
        status: ready ? 'ready' : 'unavailable',
      }),
    )
  })
  if (auth) {
    app.use('/auth', auth.protect, auth.router)
    if (organizations) app.use('/organizations', auth.protect, organizations)
  }
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' })
  })
  const handleError: ErrorRequestHandler = (error: unknown, req, res, next) => {
    // Express recognizes error middleware by its four-argument signature.
    void next
    if (!res.headersSent && error instanceof HttpError) {
      res
        .status(error.status)
        .json(apiErrorSchema.parse({ error: error.message, code: error.code }))
      return
    }
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? error.status
        : undefined
    if (
      !res.headersSent &&
      (status === 400 || status === 413 || status === 415)
    ) {
      res.status(status).json({ error: 'Invalid request' })
      return
    }

    const requestId = randomUUID()
    const route: unknown = req.route?.path
    // Log only the registered route template and generated ID, never the URL or exception.
    process.stderr.write(
      JSON.stringify({
        event: 'unexpected_api_error',
        requestId,
        method: req.method,
        route: typeof route === 'string' ? route : null,
        status: 500,
      }) + '\n',
    )
    if (res.headersSent) {
      res.destroy()
      return
    }
    res.set('X-Request-ID', requestId)
    res.status(500).json({ error: 'Internal server error' })
  }
  app.use(handleError)
  return app
}
