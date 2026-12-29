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
  token: z.string().regex(/^[a-f0-9]{64}$/, 'Enter the code from your email.'),
  password: z
    .string()
    .min(15, 'Use at least 15 characters.')
    .max(1024, 'Password must be at most 1,024 characters.'),
  name: persistedText
    .trim()
    .min(1, 'Enter your full name.')
    .max(200, 'Full name must be at most 200 characters.'),
  organization: createOrganizationRequestSchema,
})
export const registerResponseSchema = authResponseSchema.extend(
  organizationResponseSchema.shape,
)

export type RegisterRequest = z.infer<typeof registerRequestSchema>
