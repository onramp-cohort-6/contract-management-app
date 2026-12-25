import { z } from 'zod'
import { normalizedEmailSchema } from './common.js'
import { authResponseSchema } from './auth.js'
import {
  organizationParamsSchema,
  membershipRoleSchema,
} from './organizations.js'
import { registerRequestSchema } from './registration.js'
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
