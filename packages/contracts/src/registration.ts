import { z } from 'zod'
import { normalizedEmailSchema, persistedText } from './common.js'
import { authResponseSchema } from './auth.js'
import {
  createOrganizationRequestSchema,
  organizationResponseSchema,
} from './organizations.js'
export const requestRegistrationEmailSchema = z.strictObject({
  email: normalizedEmailSchema,
})
export const registrationEmailResponseSchema = z.object({
  accepted: z.literal(true),
})
export const registerRequestSchema = z.strictObject({
  email: normalizedEmailSchema,
  token: z.string().regex(/^[a-f0-9]{64}$/),
  password: z.string().min(15).max(1024),
  name: persistedText.trim().min(1).max(200),
  organization: createOrganizationRequestSchema,
})
export const registerResponseSchema = authResponseSchema.extend(
  organizationResponseSchema.shape,
)

export type RegisterRequest = z.infer<typeof registerRequestSchema>
