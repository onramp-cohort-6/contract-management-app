import type { RequestHandler } from 'express'
import { HttpError } from '../http-error.js'
export function requestSecurity(origin: string): {
  headers: RequestHandler
  preflight: RequestHandler
  protect: RequestHandler
} {
  const headers: RequestHandler = (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.vary('Origin')
    if (req.get('Origin') === origin) {
      res.set('Access-Control-Allow-Origin', origin)
      res.set('Access-Control-Allow-Credentials', 'true')
      res.set('Access-Control-Expose-Headers', 'Retry-After, X-Request-ID')
    }
    next()
  }

  const allowedMethods = ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE']
  const allowedHeaders = ['Content-Type', 'X-Pactly-CSRF']
  const preflight: RequestHandler = (req, res, next) => {
    if (req.method !== 'OPTIONS') {
      next()
      return
    }
    res.vary('Access-Control-Request-Method')
    res.vary('Access-Control-Request-Headers')
    const method = req.get('Access-Control-Request-Method')
    const requestedHeaders = req.get('Access-Control-Request-Headers')
    if (
      req.get('Origin') !== origin ||
      !method ||
      !allowedMethods.includes(method) ||
      requestedHeaders
        ?.split(',')
        .some(
          (header) =>
            !allowedHeaders.some(
              (allowed) =>
                allowed.toLowerCase() === header.trim().toLowerCase(),
            ),
        )
    ) {
      throw new HttpError(403, 'CORS preflight not allowed')
    }
    res.set('Access-Control-Allow-Methods', allowedMethods.join(', '))
    res.set('Access-Control-Allow-Headers', allowedHeaders.join(', '))
    res.status(204).end()
  }

  const protect: RequestHandler = (req, _res, next) => {
    const suppliedOrigin = req.get('Origin')
    const trusted = suppliedOrigin === origin
    if (
      (suppliedOrigin && !trusted) ||
      (!['GET', 'HEAD'].includes(req.method) &&
        (!trusted || req.get('X-Pactly-CSRF') !== '1'))
    ) {
      throw new HttpError(403, 'Origin or CSRF header not accepted')
    }
    next()
  }

  return { headers, preflight, protect }
}
