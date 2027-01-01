import { z } from 'zod'
import { persistedText } from './common.js'
import { maxAgreementLength } from './documents.js'

const id = z.uuid().toLowerCase()
const timestamp = z.iso.datetime()
const offset = z.int().min(0).max(maxAgreementLength)
const visibleText = (limit: number) =>
  persistedText
    .min(1)
    .max(limit)
    .refine((value) => Boolean(value.trim()) && !/[\uD800-\uDFFF]/u.test(value))

export const aiCitationSchema = z
  .strictObject({
    documentVersionId: id,
    segmentId: z.string().regex(/^s-[1-9]\d{0,4}$/),
    quote: visibleText(2048),
    startOffset: offset,
    endOffset: offset,
  })
  .refine(
    ({ startOffset, endOffset, quote }) =>
      endOffset - startOffset === quote.length,
    { message: 'Citation offsets must span the exact quotation.' },
  )

export const aiSummarySectionKeySchema = z.enum([
  'overview',
  'parties',
  'effective_date',
  'expiry_date',
  'payment',
  'renewal',
  'termination',
  'liability',
])
const quotedDate = z
  .strictObject({
    quote: visibleText(1000),
    basis: z.enum(['calendar', 'explicit', 'inferred', 'ambiguous', 'invalid']),
    iso: z.iso.date().nullable(),
  })
  .refine(
    ({ basis, iso }) =>
      (basis === 'ambiguous' || basis === 'invalid') === (iso === null),
  )
export type AIQuotedDate = z.infer<typeof quotedDate>

const claim = z
  .strictObject({
    text: visibleText(1000),
    dates: z.array(quotedDate).max(1000).optional(),
    // One excerpt may occur many times. Bound the total evidence by the saved
    // agreement length and require distinct, ordered ranges.
    citations: z
      .array(aiCitationSchema)
      .min(1)
      .max(maxAgreementLength)
      .refine((items) =>
        items.every(
          (item, i) => !i || items[i - 1].endOffset <= item.startOffset,
        ),
      ),
  })
  .refine(
    ({ text, dates }) =>
      !dates || dates.every(({ quote }) => text.includes(quote)),
  )
export const maxAISummaryClaimsPerSection = 16
const reviewReason = z.enum([
  'inferred_date',
  'ambiguous_date',
  'invalid_date',
  'missing_date',
  'ambiguous_currency',
  'missing_rate',
  'unclear_relationship',
  'unverified_topic',
  'qualification',
])
export type AIReviewReason = z.infer<typeof reviewReason>
const summarySection = z.discriminatedUnion('status', [
  z.strictObject({
    key: aiSummarySectionKeySchema,
    status: z.literal('supported'),
    claims: z.array(claim).min(1).max(maxAISummaryClaimsPerSection),
  }),
  z.strictObject({
    key: aiSummarySectionKeySchema,
    status: z.literal('uncertain'),
    // Earlier results have a status but no recorded reasons.
    reviewReasons: z
      .array(reviewReason)
      .min(1)
      .max(reviewReason.options.length)
      .optional(),
    claims: z.array(claim).min(1).max(maxAISummaryClaimsPerSection),
  }),
  z.strictObject({
    key: aiSummarySectionKeySchema,
    status: z.literal('conflicting'),
    claims: z.array(claim).min(2).max(maxAISummaryClaimsPerSection),
  }),
  z.strictObject({
    key: aiSummarySectionKeySchema,
    status: z.literal('not_found'),
    claims: z.tuple([]),
  }),
])

export const aiSummaryResultSchema = z.strictObject({
  schemaVersion: z.literal(1),
  // Earlier stored results predate the coverage indicator.
  coverage: z.literal('selected_excerpts').optional(),
  sections: z
    .array(summarySection)
    .min(1)
    .max(aiSummarySectionKeySchema.options.length)
    .refine(
      (sections) =>
        new Set(sections.map(({ key }) => key)).size === sections.length,
      {
        message: 'Each summary section can appear only once.',
      },
    )
    .refine(
      (sections) => sections.some((section) => section.claims.length > 0),
      {
        message: 'A summary needs at least one evidenced claim.',
      },
    ),
})

export const aiAnalysisStatusSchema = z.enum([
  'pending',
  'processing',
  'completed',
  'failed',
  'cancelled',
])
export const aiAnalysisFailureSchema = z.enum([
  'provider_timeout',
  'provider_unavailable',
  'invalid_output',
  'context_limit',
  'execution_expired',
  'deadline_exceeded',
])
export const aiAnalysisCancellationSchema = z.enum([
  'access_revoked',
  'source_changed',
])

const state = z.strictObject({
  id,
  documentVersionId: id,
  kind: z.literal('summary'),
  createdAt: timestamp,
})
const completed = state.extend({
  status: z.literal('completed'),
  finishedAt: timestamp,
  errorCode: z.null(),
})

export const aiAnalysisStateSchema = z.discriminatedUnion('status', [
  state.extend({
    status: z.enum(['pending', 'processing']),
    finishedAt: z.null(),
    errorCode: z.null(),
  }),
  completed,
  state.extend({
    status: z.literal('failed'),
    finishedAt: timestamp,
    errorCode: aiAnalysisFailureSchema,
  }),
  state.extend({
    status: z.literal('cancelled'),
    finishedAt: timestamp,
    errorCode: aiAnalysisCancellationSchema,
  }),
])

export const aiModelProvenanceSchema = z.strictObject({
  provider: visibleText(32),
  model: visibleText(150),
  modelDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .nullable(),
  promptVersion: visibleText(50),
})

const request = z.strictObject({ requestId: id, documentVersionId: id })
export const generateAISummarySchema = request.extend({
  action: z.enum(['generate', 'regenerate']),
})
export const retryAISummaryBodySchema = request
export const aiSummaryRetryParamsSchema = z.strictObject({
  organizationId: id,
  contractId: id,
  analysisId: id,
})
export const requestAISummarySchema = z.discriminatedUnion('action', [
  generateAISummarySchema,
  request.extend({ action: z.literal('retry'), failedAnalysisId: id }),
])
export const aiSummaryQuerySchema = z.strictObject({
  documentVersionId: id.optional(),
  regenerationRequestId: id.optional(),
})
export const aiSummaryRequestResponseSchema = z.strictObject({
  analysis: aiAnalysisStateSchema,
})
export const aiSummaryResponseSchema = z
  .strictObject({
    generationAvailable: z.boolean().optional(),
    regenerationAccepted: z.boolean().optional(),
    document: z
      .strictObject({
        id,
        versionNumber: z.int().positive(),
        current: z.boolean(),
      })
      .nullable(),
    latest: aiAnalysisStateSchema.nullable(),
    summary: completed
      .extend({
        result: aiSummaryResultSchema,
        provenance: aiModelProvenanceSchema,
      })
      .nullable(),
  })
  .refine(
    ({ document, latest, summary }) =>
      (!latest || latest.documentVersionId === document?.id) &&
      (!summary ||
        (summary.documentVersionId === document?.id &&
          summary.result.sections.every(({ claims }) =>
            claims.every(({ citations }) =>
              citations.every(
                ({ documentVersionId }) => documentVersionId === document?.id,
              ),
            ),
          ))),
  )

export type AISummaryRequest = z.infer<typeof requestAISummarySchema>
export type AISummaryQuery = z.infer<typeof aiSummaryQuerySchema>
export type AISummaryResult = z.infer<typeof aiSummaryResultSchema>
export type AIModelProvenance = z.infer<typeof aiModelProvenanceSchema>
export type AIAnalysisFailure = z.infer<typeof aiAnalysisFailureSchema>
export type AIAnalysisCancellation = z.infer<
  typeof aiAnalysisCancellationSchema
>
