import {
  Router,
  type CookieOptions,
  type Request,
  type RequestHandler,
  type Response,
} from 'express'
import { rateLimit } from 'express-rate-limit'
import { parseCookie } from 'cookie'
import {
  authResponseSchema,
  acceptInvitationRequestSchema,
  loginRequestSchema,
  logoutResponseSchema,
  registrationEmailResponseSchema,
  requestRegistrationEmailSchema,
  registerRequestSchema,
  registerResponseSchema,
  registerFromInvitationRequestSchema,
  type AuthUser,
} from '@pactly/contracts'
import { accessLifetime } from './credentials.js'
import type { createSessionService } from './session-service.js'
import type { createRegistrationService } from './registration-service.js'
import type { createInvitationService } from '../organizations/invitation-service.js'
import { HttpError } from '../http-error.js'

type Sessions = ReturnType<typeof createSessionService>
type Credentials = NonNullable<Awaited<ReturnType<Sessions['login']>>>
export type AuthLocals = { user: AuthUser }

export const accessCookie = 'pactly_access'
export const refreshCookie = 'pactly_refresh'

function cookies(req: Pick<Request, 'headers'>) {
  return parseCookie(req.headers.cookie ?? '')
}

export function requireAuth(
  sessions: Sessions,
): RequestHandler<
  Record<string, string>,
  unknown,
  unknown,
  unknown,
  AuthLocals
> {
  return async (req, res, next) => {
    const user = await sessions.authenticate(cookies(req)[accessCookie])
    if (!user) throw new HttpError(401, 'Invalid or expired session')
    res.locals.user = user
    next()
  }
}

export type AuthRoutes = {
  headers: RequestHandler
  protect: RequestHandler
  router: Router
}

export function createAuthRoutes(
  sessions: Sessions,
  options: { origin: string; secure: boolean },
  registration: ReturnType<typeof createRegistrationService>,
  invitations?: ReturnType<typeof createInvitationService>,
): AuthRoutes {
  const router = Router()
  const accessOptions: CookieOptions = {
    httpOnly: true,
    secure: options.secure,
    sameSite: 'lax',
    path: '/',
  }
  const refreshOptions = { ...accessOptions, path: '/auth' }
  const clear = (res: Response) => {
    res.clearCookie(accessCookie, accessOptions)
    res.clearCookie(refreshCookie, refreshOptions)
  }
  const send = (res: Response, result: Credentials) => {
    const remaining = Math.max(0, result.expiresAt.getTime() - Date.now())
    res.cookie(accessCookie, result.accessToken, {
      ...accessOptions,
      maxAge: Math.min(accessLifetime * 1000, remaining),
    })
    res.cookie(refreshCookie, result.refreshToken, {
      ...refreshOptions,
      maxAge: remaining,
    })
    res.json(authResponseSchema.parse({ user: result.user }))
  }

  const headers: RequestHandler = (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.vary('Origin')
    if (req.get('Origin') === options.origin) {
      res.set('Access-Control-Allow-Origin', options.origin)
      res.set('Access-Control-Allow-Credentials', 'true')
    }
    next()
  }

  const protect: RequestHandler = (req, res, next) => {
    const origin = req.get('Origin')
    const trusted = origin === options.origin
    if (req.method === 'OPTIONS') {
      if (!trusted) throw new HttpError(403, 'Origin not allowed')
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE')
      res.set('Access-Control-Allow-Headers', 'Content-Type, X-Pactly-CSRF')
      res.status(204).end()
      return
    }
    if (
      (origin && !trusted) ||
      (!['GET', 'HEAD'].includes(req.method) &&
        (!trusted || req.get('X-Pactly-CSRF') !== '1'))
    ) {
      throw new HttpError(403, 'Origin or CSRF header not accepted')
    }
    next()
  }

  const attemptLimit = (limit: number, message: string) =>
    rateLimit({
      windowMs: 15 * 60_000,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: message },
    })

  router.post(
    '/register/request',
    attemptLimit(5, 'Too many registration email requests'),
    async (req, res) => {
      const body = requestRegistrationEmailSchema.safeParse(req.body)
      if (!body.success)
        throw new HttpError(400, 'Invalid registration email input')
      await registration.requestEmail(body.data.email)
      res
        .status(202)
        .json(registrationEmailResponseSchema.parse({ accepted: true }))
    },
  )
  router.post(
    '/register',
    attemptLimit(10, 'Too many registration attempts'),
    async (req, res) => {
      const body = registerRequestSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid registration input')
      const result = await registration.complete(body.data)
      res.status(201).json(registerResponseSchema.parse(result))
    },
  )

  if (invitations) {
    router.post<
      Record<string, string>,
      unknown,
      unknown,
      Request['query'],
      AuthLocals
    >(
      '/invitations/accept',
      attemptLimit(10, 'Too many invitation acceptance attempts'),
      requireAuth(sessions),
      async (req, res) => {
        const body = acceptInvitationRequestSchema.safeParse(req.body)
        if (!body.success) throw new HttpError(400, 'Invalid invitation input')
        res.json(await invitations.accept(body.data.token, res.locals.user.id))
      },
    )
    router.post(
      '/invitations/register',
      attemptLimit(10, 'Too many invitation registration attempts'),
      async (req, res) => {
        const body = registerFromInvitationRequestSchema.safeParse(req.body)
        if (!body.success)
          throw new HttpError(400, 'Invalid invitation registration input')
        res.status(201).json(await invitations.register(body.data))
      },
    )
  }

  router.post(
    '/login',
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 10,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many login attempts' },
    }),
    async (req, res) => {
      const body = loginRequestSchema.safeParse(req.body)
      if (!body.success) throw new HttpError(400, 'Invalid login input')
      const jar = cookies(req)
      const result = await sessions.login(
        body.data.email,
        body.data.password,
        jar[refreshCookie],
        jar[accessCookie],
      )
      if (!result) throw new HttpError(401, 'Invalid email or password')
      send(res, result)
    },
  )
  router.post('/refresh', async (req, res) => {
    const result = await sessions.refresh(cookies(req)[refreshCookie])
    if (!result) {
      clear(res)
      throw new HttpError(401, 'Invalid or expired session')
    }
    send(res, result)
  })
  router.post('/logout', async (req, res) => {
    const jar = cookies(req)
    await sessions.logout(jar[refreshCookie], jar[accessCookie])
    clear(res)
    res.json(logoutResponseSchema.parse({ success: true }))
  })
  router.get<Record<string, string>, unknown, unknown, unknown, AuthLocals>(
    '/me',
    requireAuth(sessions),
    (_req, res) => {
      res.json(authResponseSchema.parse({ user: res.locals.user }))
    },
  )
  return { headers, protect, router }
}
