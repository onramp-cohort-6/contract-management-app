import { z } from 'zod'
import { persistedText } from './common.js'

export const maxAgreementLength = 60_000
// Fits an agreement of that length in any language with its contract details.
export const maxContractRequestBytes = 400 * 1024
const maxTextLength = maxAgreementLength
const textLimitMessage = 'Keep the agreement to 60,000 characters or fewer.'

const mark = z.strictObject({ type: z.enum(['bold', 'italic', 'underline']) })
const marks = z
  .array(mark)
  .max(3)
  .refine((marks) => new Set(marks.map((m) => m.type)).size === marks.length)
  .optional()
const inline = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('text'),
    text: persistedText
      .min(1)
      .max(maxTextLength, textLimitMessage)
      .refine((value) => !/[\uD800-\uDFFF]/u.test(value)),
    marks,
  }),
  z.strictObject({
    type: z.literal('hardBreak'),
    marks,
  }),
])
const content = z.array(inline).max(2000).optional()
const paragraph = z.strictObject({ type: z.literal('paragraph'), content })
const heading = z.strictObject({
  type: z.literal('heading'),
  attrs: z.strictObject({ level: z.int().min(1).max(3) }),
  content,
})

// Finite schemas bound recursion before parsing untrusted JSON.
function lists<T extends z.ZodType>(children: T) {
  const items = z
    .array(
      z.strictObject({
        type: z.literal('listItem'),
        content: z.tuple([paragraph], children),
      }),
    )
    .min(1)
    .max(500)
  return z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('bulletList'), content: items }),
    z.strictObject({
      type: z.literal('orderedList'),
      attrs: z
        .strictObject({
          start: z.int().min(1).max(999999),
          type: z.null().optional(),
        })
        .optional(),
      content: items,
    }),
  ])
}
const nested = lists(paragraph)
const list = lists(z.union([paragraph, nested]))
const document = z.strictObject({
  type: z.literal('doc'),
  content: z
    .array(z.union([paragraph, heading, list]))
    .min(1)
    .max(1000),
})
export type RichText = z.infer<typeof document>

export function documentText(document: RichText) {
  function block(node: RichText['content'][number]): string {
    if (node.type === 'paragraph' || node.type === 'heading')
      return (node.content ?? [])
        .map((child) => (child.type === 'text' ? child.text : '\n'))
        .join('')
    return node.content
      .map((item, index) => {
        const prefix =
          node.type === 'bulletList'
            ? '\u2022 '
            : (node.attrs?.start ?? 1) + index + '. '
        return prefix + item.content.map(block).join('\n')
      })
      .join('\n')
  }
  return document.content.map(block).join('\n')
}

function hasText(node: RichText['content'][number]): boolean {
  if (node.type === 'paragraph' || node.type === 'heading')
    return Boolean(
      node.content?.some((child) => child.type === 'text' && child.text.trim()),
    )
  return node.content.some((item) => item.content.some(hasText))
}

export const richTextSchema = document.superRefine((value, ctx) => {
  const text = documentText(value)
  if (!value.content.some(hasText))
    ctx.addIssue({
      code: 'custom',
      message: 'Write some agreement text first.',
    })
  if (text.length > maxTextLength)
    ctx.addIssue({
      code: 'custom',
      message: textLimitMessage,
    })
})

// The PDF is kept for a while so a contract can be saved with it. Its text has
// one entry per page.
export const contractUploadResponseSchema = z.object({
  uploadId: z.uuid(),
  pages: z.array(
    z.object({ pageNumber: z.int().positive(), text: z.string() }),
  ),
})

// Names the PDF a member is looking at, so a later replacement is not sent instead.
export const contractPdfQuerySchema = z.strictObject({
  versionNumber: z.coerce.number().int().positive().max(2147483647).optional(),
})

export const contractDocumentResponseSchema = z.object({
  contractVersion: z.int().positive(),
  document: z
    .strictObject({
      versionNumber: z.int().positive(),
      content: richTextSchema,
    })
    .nullable(),
  // The original PDF, which can come from an earlier version than the text.
  file: z
    .strictObject({
      versionNumber: z.int().positive(),
      filename: z.string(),
    })
    .nullable()
    .default(null),
})
