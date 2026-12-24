export * from './common.js'
export * from './health.js'
export * from './auth.js'
export * from './organizations.js'
export * from './registration.js'
export * from './invitations.js'
export * from './contracts.js'

import { z } from 'zod'
import { persistedText } from './common.js'
import { createOrganizationRequestSchema } from './organizations.js'

export const documentSourceSchema = z.enum(['pdf', 'text', 'rich_text'])
export const processingStatusSchema = z.enum([
  'pending',
  'processing',
  'completed',
  'failed',
])
const templateVersionSummarySchema = z.object({
  id: z.uuid(),
  versionNumber: z.int().positive(),
  sourceType: documentSourceSchema,
  originalFilename: z.string().nullable(),
  processingStatus: processingStatusSchema,
  createdById: z.uuid(),
  createdAt: z.iso.datetime(),
})
const templateSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  createdById: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  latestVersion: templateVersionSummarySchema.nullable(),
})
export const templateListResponseSchema = z.object({
  templates: z.array(templateSummarySchema),
})
export const templateResponseSchema = z.object({
  template: templateSummarySchema,
})
const templateDetailsSchema = z.strictObject({
  name: persistedText.trim().min(1).max(250),
  description: createOrganizationRequestSchema.shape.description,
})
// PDF requests also carry a multipart file.
export const createTemplateRequestSchema = z.discriminatedUnion('sourceType', [
  templateDetailsSchema.extend({ sourceType: z.literal('pdf') }),
  templateDetailsSchema.extend({
    sourceType: z.literal('text'),
    contentText: persistedText.trim().min(1).max(200_000),
  }),
])
export const pdfFilenameSchema = persistedText.min(1).max(255)
export type CreateTemplateRequest = z.infer<typeof createTemplateRequestSchema>
export type TemplateSummary = z.infer<typeof templateSummarySchema>
