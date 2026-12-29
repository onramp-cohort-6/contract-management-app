import { isDeepStrictEqual } from 'node:util'
import type { Database, Prisma } from '@pactly/database'
import {
  contractDocumentResponseSchema,
  documentText,
  type RichText,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
import { visibleContracts } from './records.js'

export async function currentDocument(
  db: Database,
  tenantId: string,
  contractId: string,
) {
  const contract = await db.$transaction(
    (tx) =>
      tx.contract.findFirst({
        where: { ...visibleContracts(tenantId), id: contractId },
        select: {
          version: true,
          documentVersions: {
            orderBy: { versionNumber: 'desc' },
            take: 1,
            select: { contentJson: true, versionNumber: true },
          },
        },
      }),
    { isolationLevel: 'RepeatableRead' },
  )
  if (!contract) throw new HttpError(404, 'Contract not found')
  const [latest] = contract.documentVersions
  return contractDocumentResponseSchema.parse({
    contractVersion: contract.version,
    document: latest
      ? { versionNumber: latest.versionNumber, content: latest.contentJson }
      : null,
  })
}

// The caller holds the contract row lock or has just inserted the contract.
export async function appendDocument(
  tx: Prisma.TransactionClient,
  tenantId: string,
  contractId: string,
  actorId: string,
  content: RichText,
) {
  const latest = await tx.contractDocumentVersion.findFirst({
    where: { tenantId, contractId },
    orderBy: { versionNumber: 'desc' },
    select: { contentJson: true, versionNumber: true },
  })
  if (latest && isDeepStrictEqual(latest.contentJson, content)) return
  await tx.contractDocumentVersion.create({
    data: {
      tenantId,
      contractId,
      createdById: actorId,
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      sourceType: 'rich_text',
      processingStatus: 'completed',
      contentJson: content,
      contentText: documentText(content),
    },
  })
}
