import type { Request, RequestHandler } from 'express'
import { parseCookie } from 'cookie'
import type { AuthUser } from '@pactly/contracts'
import type { createSessionService } from './session-service.js'
import { HttpError } from '../http-error.js'
type Sessions = ReturnType<typeof createSessionService>
export type AuthLocals = { user: AuthUser; sessionId: string }

export const accessCookie = 'pactly_access'
export const refreshCookie = 'pactly_refresh'

export function cookies(req: Pick<Request, 'headers'>) {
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
    const session = await sessions.authenticate(cookies(req)[accessCookie])
    if (!session) throw new HttpError(401, 'Invalid or expired session')
    res.locals.user = session.user
    res.locals.sessionId = session.sessionId
    next()
  }
}
