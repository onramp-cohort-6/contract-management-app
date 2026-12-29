import { z } from 'zod'
import { persistedText } from './common.js'
export const organizationParamsSchema = z.object({ organizationId: z.uuid() })
export const createOrganizationRequestSchema = z.strictObject({
  name: persistedText
    .trim()
    .min(1, 'Enter an organization name.')
    .max(200, 'Organization name must be at most 200 characters.'),
  description: persistedText
    .trim()
    .max(2000, 'Description must be at most 2,000 characters.')
    .optional(),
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

export type CreateOrganizationRequest = z.infer<
  typeof createOrganizationRequestSchema
>
export type CreateOrganizationIntent = z.infer<
  typeof createOrganizationIntentSchema
>
export type OrganizationSummary = z.infer<typeof organizationSchema>
export type MembershipRole = z.infer<typeof membershipRoleSchema>
export type OrganizationMember = z.infer<typeof organizationMemberSchema>
export type UpdateOrganizationRequest = z.infer<
  typeof updateOrganizationRequestSchema
>
