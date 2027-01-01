import { z } from 'zod'
export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email('Enter a valid email address.')
      .max(320, 'Email address must be at most 320 characters.'),
  )
const apiErrorCodeSchema = z.enum([
  'contract_version_conflict',
  'template_version_conflict',
  'contract_creation_conflict',
  'contract_creation_unavailable',
  'contract_upload_unavailable',
  'logout_session_mismatch',
  'organization_creation_conflict',
  'organization_creation_unavailable',
  'ai_request_conflict',
  'ai_document_conflict',
  'ai_document_unavailable',
  'ai_retry_unavailable',
  'ai_unavailable',
])
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>
export const apiErrorSchema = z.object({
  error: z.string(),
  code: apiErrorCodeSchema.optional().catch(undefined),
})

export const persistedText = z
  .string()
  .refine((value) => !value.includes('\u0000'), {
    message: 'Remove unsupported characters.',
  })
