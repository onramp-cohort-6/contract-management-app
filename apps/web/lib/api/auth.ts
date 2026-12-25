import {
  sessionResponseSchema,
  loginRequestSchema,
  logoutResponseSchema,
  registrationEmailResponseSchema,
  requestRegistrationEmailSchema,
  registerResponseSchema,
  registerRequestSchema,
} from '@pactly/contracts'
import { type Request, input } from './transport'
export function authEndpoints(request: Request) {
  return {
    me: () => request('/auth/me', sessionResponseSchema),
    login: (body: unknown) =>
      request(
        '/auth/login',
        sessionResponseSchema,
        input(loginRequestSchema, body),
      ),
    refresh: () => request('/auth/refresh', sessionResponseSchema, {}),
    logout: (sessionId: string) =>
      request('/auth/logout', logoutResponseSchema, { sessionId }),
    requestCode: (body: unknown) =>
      request(
        '/auth/register/request',
        registrationEmailResponseSchema,
        input(requestRegistrationEmailSchema, body),
      ),
    register: (body: unknown) =>
      request(
        '/auth/register',
        registerResponseSchema,
        input(registerRequestSchema, body),
      ),
  }
}
