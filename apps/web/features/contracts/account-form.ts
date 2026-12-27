import { z } from 'zod'
import type { JSONContent } from '@tiptap/react'
import {
  createContractRequestSchema,
  type ContractRecord,
  type CreateContractRequest,
} from '@pactly/contracts'
import { contractStatusSchema, type ContractMetadata } from '@/lib/demo-models'
import {
  accountStatuses,
  contractDetails,
  statusLabels,
} from './account-contracts'

export function contractDefaults(record?: ContractRecord): ContractMetadata {
  if (record) return { ...contractDetails(record), value: record.value ?? '' }
  return {
    title: '',
    counterparty: '',
    status: 'Draft',
    effective: '',
    expiry: '',
    value: '',
    currency: 'USD',
    payment: '',
    renewal: '',
    tags: [],
    notes: '',
  }
}

const fieldNames: Record<string, string> = {
  expiryDate: 'expiry',
  effectiveDate: 'effective',
  paymentTerms: 'payment',
  renewalTerms: 'renewal',
}

// The shared API schema owns business validation. Translate its issue paths
// back to the existing metadata controls.
export const accountFormSchema = z
  .object({
    document: z
      .custom<JSONContent>(
        (value) => typeof value === 'object' && value !== null,
      )
      .optional(),
    title: z.string(),
    counterparty: z.string(),
    status: contractStatusSchema,
    effective: z.string(),
    expiry: z.string(),
    value: z.string(),
    currency: z.string(),
    payment: z.string(),
    renewal: z.string(),
    tags: z.array(z.string()),
    notes: z.string(),
  })
  .transform((fields, ctx) => {
    const result = createContractRequestSchema.safeParse({
      ...(fields.document !== undefined && { document: fields.document }),
      title: fields.title,
      counterparty: fields.counterparty,
      status: accountStatuses[fields.status],
      effectiveDate: fields.effective || null,
      expiryDate: fields.expiry || null,
      value: fields.value.trim() || null,
      currency: fields.currency || null,
      paymentTerms: fields.payment,
      renewalTerms: fields.renewal,
      tags: fields.tags.filter((tag) => tag.trim()),
      notes: fields.notes,
    })
    if (result.success) return result.data
    for (const issue of result.error.issues) {
      const key = String(issue.path[0])
      ctx.addIssue({
        code: 'custom',
        path: [fieldNames[key] ?? key],
        message: issue.message,
      })
    }
    return z.NEVER
  })

export function intentDefaults(
  intent: CreateContractRequest,
): ContractMetadata {
  return {
    title: intent.title,
    counterparty: intent.counterparty,
    status: statusLabels[intent.status],
    effective: intent.effectiveDate ?? '',
    expiry: intent.expiryDate ?? '',
    value: intent.value ?? '',
    currency: intent.currency ?? '',
    payment: intent.paymentTerms ?? '',
    renewal: intent.renewalTerms ?? '',
    tags: intent.tags,
    notes: intent.notes ?? '',
  }
}
