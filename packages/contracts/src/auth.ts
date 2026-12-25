import { z } from 'zod'
import { normalizedEmailSchema } from './common.js'
export const loginRequestSchema = z.strictObject({
  email: normalizedEmailSchema,
  password: z.string().min(1).max(1024),
})
export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
})
export const authResponseSchema = z.object({ user: authUserSchema })
export const sessionResponseSchema = authResponseSchema.extend({
  sessionId: z.uuid(),
})
export const logoutRequestSchema = z.strictObject({
  sessionId: z.uuid().optional(),
})
export const logoutResponseSchema = z.object({ success: z.literal(true) })
export type AuthUser = z.infer<typeof authUserSchema>
