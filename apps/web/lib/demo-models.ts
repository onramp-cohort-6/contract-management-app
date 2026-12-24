import { z } from 'zod'

export const contractStatusSchema = z.enum([
  'Draft',
  'Active',
  'Expired',
  'Terminated',
])
export const processingSchema = z.enum([
  'Pending',
  'Processing',
  'Completed',
  'Failed',
])
export const roleSchema = z.enum(['Owner', 'Editor', 'Viewer'])

const documentSchema = z.object({
  text: z.string(),
  fileName: z.string().optional(),
  documentKey: z.string().optional(),
})

const contractSchema = documentSchema.extend({
  id: z.string(),
  title: z.string(),
  counterparty: z.string(),
  status: contractStatusSchema,
  expiry: z.string(),
  effective: z.string(),
  value: z.string(),
  currency: z.string(),
  payment: z.string(),
  renewal: z.string(),
  tags: z.array(z.string()),
  notes: z.string(),
  processing: processingSchema,
  updated: z.string(),
  history: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      by: z.string(),
      date: z.string(),
    }),
  ),
  summaryGenerated: z.boolean(),
  documentVersion: z.number().int().nonnegative().optional(),
})

const templateSchema = documentSchema.extend({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  updated: z.string(),
})

const memberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
  joined: z.string(),
})

const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: roleSchema,
  status: z.enum(['Pending', 'Expired', 'Accepted']),
  expiry: z.string(),
})

export const organizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  contracts: z.array(contractSchema),
  templates: z.array(templateSchema),
  members: z.array(memberSchema),
  invitations: z.array(invitationSchema),
})

export type Status = z.infer<typeof contractStatusSchema>
export type Processing = z.infer<typeof processingSchema>
export type Role = z.infer<typeof roleSchema>
export type Contract = z.infer<typeof contractSchema>
export type ContractMetadata = Pick<
  Contract,
  | 'title'
  | 'counterparty'
  | 'status'
  | 'effective'
  | 'expiry'
  | 'value'
  | 'currency'
  | 'payment'
  | 'renewal'
  | 'tags'
  | 'notes'
>
export type Template = z.infer<typeof templateSchema>
export type Member = z.infer<typeof memberSchema>
export type Organization = z.infer<typeof organizationSchema>
