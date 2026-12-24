import { z } from 'zod'

export const healthResponseSchema = z.object({ status: z.literal('ok') })
export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
})
export type HealthResponse = z.infer<typeof healthResponseSchema>
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(320))
export const loginRequestSchema = z.strictObject({
  email: normalizedEmailSchema,
  password: z.string().min(1).max(1024),
})
export const authUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
})
export const authResponseSchema = z.object({ user: authUserSchema })
export const sessionResponseSchema = authResponseSchema.extend({
  sessionId: z.uuid(),
})
export const logoutRequestSchema = z.strictObject({
  sessionId: z.uuid().optional(),
})
export const logoutResponseSchema = z.object({ success: z.literal(true) })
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

export type AuthUser = z.infer<typeof authUserSchema>

export const organizationParamsSchema = z.object({ organizationId: z.uuid() })
const persistedText = z.string().refine((value) => !value.includes('\u0000'), {
  message: 'Text cannot contain a NUL character',
})
export const createOrganizationRequestSchema = z.strictObject({
  name: persistedText.trim().min(1).max(200),
  description: persistedText.trim().max(2000).optional(),
})
export const createOrganizationIntentSchema =
  createOrganizationRequestSchema.extend({
    requestId: z.uuid(),
  })
export const membershipRoleSchema = z.enum(['owner', 'editor', 'viewer'])
export const membershipParamsSchema = organizationParamsSchema.extend({
  membershipId: z.uuid(),
})
export const updateMembershipRoleRequestSchema = z.strictObject({
  role: membershipRoleSchema,
})
export const updateOrganizationRequestSchema = createOrganizationRequestSchema
  .partial()
  .extend({
    description: createOrganizationRequestSchema.shape.description.nullable(),
  })
  .refine(
    ({ name, description }) => name !== undefined || description !== undefined,
  )
const organizationMemberUserSchema = z.object({
  id: z.uuid(),
  // Retained profiles can contain addresses that current auth validation rejects.
  email: z.string(),
  name: z.string(),
})
export const organizationMemberSchema = z.object({
  id: z.uuid(),
  role: membershipRoleSchema,
  joinedAt: z.iso.datetime(),
  user: organizationMemberUserSchema,
})
export const organizationMemberResponseSchema = z.object({
  member: organizationMemberSchema,
})
export const organizationMembersResponseSchema = z.object({
  members: z.array(organizationMemberSchema),
})
export const organizationSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  role: membershipRoleSchema,
})
export const organizationResponseSchema = z.object({
  organization: organizationSchema,
})
export const organizationListResponseSchema = z.object({
  organizations: z.array(organizationSchema),
})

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

export const invitationParamsSchema = organizationParamsSchema.extend({
  invitationId: z.uuid(),
})
export const createInvitationRequestSchema = z.strictObject({
  email: normalizedEmailSchema,
  role: membershipRoleSchema,
})
export const acceptInvitationRequestSchema = z.strictObject({
  token: registerRequestSchema.shape.token,
})
export const registerFromInvitationRequestSchema =
  acceptInvitationRequestSchema.extend({
    name: registerRequestSchema.shape.name,
    password: registerRequestSchema.shape.password,
  })
export const invitationStatusSchema = z.enum([
  'pending',
  'expired',
  'accepted',
  'revoked',
])
const invitationSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  role: membershipRoleSchema,
  status: invitationStatusSchema,
  invitedById: z.uuid(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  acceptedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
})
export const invitationResponseSchema = z.object({
  invitation: invitationSchema,
})
export const invitationsResponseSchema = z.object({
  invitations: z.array(invitationSchema),
})
export const acceptInvitationResponseSchema = z.object({
  organizationId: z.uuid(),
  role: membershipRoleSchema,
})
export const registerFromInvitationResponseSchema = authResponseSchema.extend(
  acceptInvitationResponseSchema.shape,
)
export type CreateInvitationRequest = z.infer<
  typeof createInvitationRequestSchema
>
export type RegisterFromInvitationRequest = z.infer<
  typeof registerFromInvitationRequestSchema
>
export type InvitationStatus = z.infer<typeof invitationStatusSchema>
export type OrganizationInvitation = z.infer<typeof invitationSchema>

export type CreateOrganizationRequest = z.infer<
  typeof createOrganizationRequestSchema
>
export type CreateOrganizationIntent = z.infer<
  typeof createOrganizationIntentSchema
>
export type RegisterRequest = z.infer<typeof registerRequestSchema>
export type OrganizationSummary = z.infer<typeof organizationSchema>
export type MembershipRole = z.infer<typeof membershipRoleSchema>
export type OrganizationMember = z.infer<typeof organizationMemberSchema>
export type UpdateOrganizationRequest = z.infer<
  typeof updateOrganizationRequestSchema
>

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
  .date()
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
const optionalContractText = (max: number) =>
  persistedText
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()
    .optional()

const contractFields = {
  title: persistedText.trim().min(1).max(250),
  counterparty: persistedText.trim().min(1).max(250),
  effectiveDate: contractDateSchema.nullable().optional(),
  expiryDate: contractDateSchema.nullable().optional(),
  value: contractValueSchema.nullable().optional(),
  currency: currencySchema.nullable().optional(),
  paymentTerms: optionalContractText(5000),
  renewalTerms: optionalContractText(5000),
  notes: optionalContractText(10_000),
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
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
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
