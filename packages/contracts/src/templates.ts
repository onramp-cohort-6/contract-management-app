import { z } from 'zod'
import { persistedText } from './common.js'
import {
  createOrganizationRequestSchema,
  organizationParamsSchema,
} from './organizations.js'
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
  version: z.int().positive(),
  latestVersion: templateVersionSummarySchema.nullable(),
})
export const templateListResponseSchema = z.object({
  templates: z.array(templateSummarySchema),
})
export const templateResponseSchema = z.object({
  template: templateSummarySchema,
})
export const templateDetailResponseSchema = templateResponseSchema.extend({
  contentText: z.string().nullable(),
})
// Text extracted from a PDF version, one entry per page. Pages are listed only
// once extraction completes, and error explains a failed one.
export const templateTextResponseSchema = z.object({
  versionId: z.uuid(),
  versionNumber: z.int().positive(),
  processingStatus: processingStatusSchema,
  error: z.string().nullable(),
  pages: z.array(
    z.object({ pageNumber: z.int().positive(), text: z.string() }),
  ),
})
export const templateParamsSchema = organizationParamsSchema.extend({
  templateId: z.uuid(),
})
// Without a version, downloads and extracted text follow the latest one.
export const templateDownloadQuerySchema = z.strictObject({
  versionId: z.uuid().optional(),
})
const templateDetailsSchema = z.strictObject({
  name: persistedText
    .trim()
    .min(1, 'Enter a template name.')
    .max(250, 'Template name must be at most 250 characters.'),
  description: createOrganizationRequestSchema.shape.description,
})
// Browsers send multipart line breaks as CRLF, which would count twice toward
// the limit and differ from the text that was entered.
const templateTextSchema = persistedText
  .overwrite((value) => value.replace(/\r\n?/g, '\n'))
  .trim()
  .min(1, 'Enter reference text.')
  .max(200_000, 'Reference text must be at most 200,000 characters.')
// PDF requests also carry a multipart file.
export const createTemplateRequestSchema = z.discriminatedUnion('sourceType', [
  templateDetailsSchema.extend({ sourceType: z.literal('pdf') }),
  templateDetailsSchema.extend({
    sourceType: z.literal('text'),
    contentText: templateTextSchema,
  }),
])
export const deleteTemplateRequestSchema = z.strictObject({
  version: templateSummarySchema.shape.version,
})
// New text or a multipart PDF file becomes the next version.
export const updateTemplateRequestSchema = templateDetailsSchema
  .partial()
  .extend({
    description: templateDetailsSchema.shape.description.nullable(),
    contentText: templateTextSchema.optional(),
    ...deleteTemplateRequestSchema.shape,
  })
export const pdfFilenameSchema = persistedText
  .min(1)
  .max(255)
  .regex(/\.pdf$/i)

// Template names and uploaded filenames are user input. Remove characters that
// can disguise a file or that file systems reject, and always set the extension
// from the document type.
export function templateFilename(name: string, extension: 'pdf' | 'txt') {
  const cleaned = name
    .replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, '')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  const base = cleaned.toLowerCase().endsWith(`.${extension}`)
    ? cleaned.slice(0, -extension.length - 1)
    : cleaned
  const stem =
    [...base]
      .slice(0, 200)
      .join('')
      .replace(/[.\s]+$/, '') || 'template'
  // Windows reserves these device names with any extension.
  const reserved = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(stem)
  return `${reserved ? '_' : ''}${stem}.${extension}`
}
export type CreateTemplateRequest = z.infer<typeof createTemplateRequestSchema>
export type UpdateTemplateRequest = z.infer<typeof updateTemplateRequestSchema>
export type TemplateDetail = z.infer<typeof templateDetailResponseSchema>
export type TemplateText = z.infer<typeof templateTextResponseSchema>
export type TemplateSummary = z.infer<typeof templateSummarySchema>
