import { z } from 'zod'
import { richTextSchema } from './documents.js'
import { persistedText } from './common.js'
import { organizationParamsSchema } from './organizations.js'
export const contractStatusSchema = z.enum([
  'draft',
  'active',
  'expired',
  'terminated',
])
export const contractParamsSchema = organizationParamsSchema.extend({
  contractId: z.uuid(),
})

// ISO dates compare correctly as strings.
const contractDateSchema = z.iso
  .date('Choose a valid date.')
  .refine((value) => value >= '1900-01-01', {
    message: 'Dates must be in 1900 or later',
  })
// A decimal string that fits numeric(19,4) without floating-point rounding.
const contractValueSchema = z.string().regex(/^\d{1,15}(\.\d{1,4})?$/, {
  message: 'Enter a positive amount with up to four decimal places',
})
const currencySchema = z.string().regex(/^[A-Z]{3}$/, {
  message: 'Use a three-letter currency code',
})
export const CONTRACT_SEARCH_LIMIT = 250
export const CONTRACT_TAG_LIMIT = 20
const contractTagSchema = persistedText
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Enter a tag')
      .max(80, 'Tags must be at most 80 characters'),
  )
// The first spelling wins when tags differ only by case.
const contractTagsSchema = z
  .array(contractTagSchema)
  .max(CONTRACT_TAG_LIMIT, `Select at most ${CONTRACT_TAG_LIMIT} tags`)
  .transform((tags) => {
    const seen = new Set<string>()
    return tags.filter((tag) => {
      const key = tag.toLowerCase()
      return !seen.has(key) && Boolean(seen.add(key))
    })
  })
const optionalContractText = (label: string, max: number) =>
  persistedText
    .trim()
    .max(
      max,
      label +
        ' must be at most ' +
        max.toLocaleString('en-US') +
        ' characters.',
    )
    .transform((value) => value || null)
    .nullable()
    .optional()

const contractFields = {
  document: richTextSchema.optional(),
  // A PDF uploaded for this contract. The document holds its reviewed text.
  documentUploadId: z.uuid().optional(),
  title: persistedText
    .trim()
    .min(1, 'Enter a contract title.')
    .max(250, 'Contract title must be at most 250 characters.'),
  counterparty: persistedText
    .trim()
    .min(1, 'Enter a counterparty.')
    .max(250, 'Counterparty must be at most 250 characters.'),
  effectiveDate: contractDateSchema.nullable().optional(),
  expiryDate: contractDateSchema.nullable().optional(),
  value: contractValueSchema.nullable().optional(),
  currency: currencySchema.nullable().optional(),
  paymentTerms: optionalContractText('Payment terms', 5000),
  renewalTerms: optionalContractText('Renewal terms', 5000),
  notes: optionalContractText('Internal notes', 10_000),
}

export function contractDatesInOrder({
  effectiveDate,
  expiryDate,
}: {
  effectiveDate?: string | null
  expiryDate?: string | null
}) {
  return !effectiveDate || !expiryDate || expiryDate >= effectiveDate
}
const dateOrderIssue = {
  path: ['expiryDate'],
  message: 'Expiry date must not be earlier than the effective date',
}
const uploadHasText = (fields: {
  document?: unknown
  documentUploadId?: string
}) => !fields.documentUploadId || fields.document !== undefined
const uploadIssue = {
  path: ['document'],
  message: 'Add the text of the uploaded PDF',
}
const currencyIssue = {
  path: ['currency'],
  message: 'Choose a currency for the contract value',
}

export const createContractRequestSchema = z
  .strictObject({
    ...contractFields,
    status: contractStatusSchema.default('draft'),
    tags: contractTagsSchema.default([]),
  })
  .refine(contractDatesInOrder, dateOrderIssue)
  .refine(uploadHasText, uploadIssue)
  .refine(({ value, currency }) => !value || Boolean(currency), currencyIssue)

export const deleteContractRequestSchema = z.strictObject({
  version: z.int().positive(),
})

export const createContractIntentSchema =
  createContractRequestSchema.safeExtend({
    requestId: z.uuid(),
  })

// A partial update can omit one side of a pair. The API must also validate the
// merged record before saving it.
export const updateContractRequestSchema = z
  .strictObject({
    ...contractFields,
    title: contractFields.title.optional(),
    counterparty: contractFields.counterparty.optional(),
    status: contractStatusSchema.optional(),
    tags: contractTagsSchema.optional(),
    ...deleteContractRequestSchema.shape,
  })
  .refine(uploadHasText, uploadIssue)
  .refine(
    ({ version, ...changes }) =>
      Boolean(version) &&
      Object.values(changes).some((value) => value !== undefined),
    { message: 'Change at least one field' },
  )
  .refine(contractDatesInOrder, dateOrderIssue)
  .refine(({ value, currency }) => !value || currency !== null, currencyIssue)

export const contractSortSchema = z.enum(['title', 'expiryDate', 'updated'])
// Express returns one repeated parameter as a string and several as an array.
export const contractListQuerySchema = z
  .strictObject({
    search: persistedText
      .trim()
      .max(
        CONTRACT_SEARCH_LIMIT,
        `Search must be at most ${CONTRACT_SEARCH_LIMIT} characters`,
      )
      .default(''),
    status: contractStatusSchema.optional(),
    tag: z
      .preprocess(
        (value) => (typeof value === 'string' ? [value] : value),
        contractTagsSchema,
      )
      .default([]),
    expiryFrom: contractDateSchema.optional(),
    expiryTo: contractDateSchema.optional(),
    sort: contractSortSchema.default('updated'),
    direction: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(1_000_000, 'Choose a page between 1 and 1,000,000.')
      .default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(8),
  })
  .refine(
    ({ expiryFrom, expiryTo }) =>
      !expiryFrom || !expiryTo || expiryFrom <= expiryTo,
    {
      path: ['expiryTo'],
      message: 'End date cannot be before start date',
    },
  )

export const contractSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  counterparty: z.string(),
  status: contractStatusSchema,
  effectiveDate: z.iso.date().nullable(),
  expiryDate: z.iso.date().nullable(),
  value: z.string().nullable(),
  currency: z.string().nullable(),
  tags: z.array(z.string()),
  version: z.int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const contractStatusChangeSchema = z.object({
  id: z.uuid(),
  // Null for the event that records creation.
  previousStatus: contractStatusSchema.nullable(),
  newStatus: contractStatusSchema,
  // Null when the system expired the contract.
  changedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  changedAt: z.iso.datetime(),
})
export const contractSchema = contractSummarySchema.extend({
  paymentTerms: z.string().nullable(),
  renewalTerms: z.string().nullable(),
  notes: z.string().nullable(),
  history: z.array(contractStatusChangeSchema),
})
export const contractResponseSchema = z.object({ contract: contractSchema })
export const contractListResponseSchema = z.object({
  contracts: z.array(contractSummarySchema),
  total: z.int().nonnegative(),
  page: z.int().positive(),
  pageSize: z.int().positive(),
})
export const tagListResponseSchema = z.object({ tags: z.array(z.string()) })

export type ContractStatus = z.infer<typeof contractStatusSchema>
export type ContractSummary = z.infer<typeof contractSummarySchema>
export type ContractStatusChange = z.infer<typeof contractStatusChangeSchema>
export type ContractRecord = z.infer<typeof contractSchema>
export type CreateContractRequest = z.infer<typeof createContractRequestSchema>
export type CreateContractIntent = z.infer<typeof createContractIntentSchema>
export type UpdateContractRequest = z.infer<typeof updateContractRequestSchema>
export type DeleteContractRequest = z.infer<typeof deleteContractRequestSchema>
export type ContractListQuery = z.infer<typeof contractListQuerySchema>
