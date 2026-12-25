import { z } from 'zod'
export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(320))
const apiErrorCodeSchema = z.enum([
  'contract_version_conflict',
  'contract_creation_conflict',
  'contract_creation_unavailable',
  'logout_session_mismatch',
  'organization_creation_conflict',
  'organization_creation_unavailable',
])
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>
export const apiErrorSchema = z.object({
  error: z.string(),
  code: apiErrorCodeSchema.optional().catch(undefined),
})

export const persistedText = z
  .string()
  .refine((value) => !value.includes('\u0000'), {
    message: 'Text cannot contain a NUL character',
  })
