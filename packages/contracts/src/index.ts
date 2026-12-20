import { z } from 'zod'

export const healthResponseSchema = z.object({ status: z.literal('ok') })
export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
})
export type HealthResponse = z.infer<typeof healthResponseSchema>
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>

export const loginRequestSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(320)),
  password: z.string().min(1).max(1024),
})
export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
})
export const authResponseSchema = z.object({ user: authUserSchema })
export const logoutResponseSchema = z.object({ success: z.literal(true) })
export const apiErrorSchema = z.object({ error: z.string() })

export type AuthUser = z.infer<typeof authUserSchema>
