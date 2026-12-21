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
