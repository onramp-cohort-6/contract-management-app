export * from './common.js'
export * from './health.js'
export * from './auth.js'
export * from './organizations.js'
export * from './registration.js'
export * from './invitations.js'
export * from './contracts.js'

import { z } from 'zod'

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
export type TemplateSummary = z.infer<typeof templateSummarySchema>
