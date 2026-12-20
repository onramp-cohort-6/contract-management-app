import express, { type Express, type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import {
  healthResponseSchema,
  readinessResponseSchema,
  apiErrorSchema,
} from '@pactly/contracts'
import { AuthError, type AuthRoutes } from './auth/router.js'

export function createApp(
  checkReadiness: () => Promise<boolean>,
  auth?: AuthRoutes,
): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  if (auth) app.use('/auth', auth.headers)
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests' },
    }),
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
  if (auth) app.use('/auth', auth.router)
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' })
  })
  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    if (res.headersSent) {
      next(error)
      return
    }
    if (error instanceof AuthError) {
      res
        .status(error.status)
        .json(apiErrorSchema.parse({ error: error.message }))
      return
    }
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? error.status
        : undefined
    const clientError = status === 400 || status === 413 || status === 415
    res.status(clientError ? status : 500).json({
      error: clientError ? 'Invalid request' : 'Internal server error',
    })
  }
  app.use(handleError)
  return app
}
