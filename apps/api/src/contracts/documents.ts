import { isDeepStrictEqual } from 'node:util'
import type { Database, Prisma } from '@pactly/database'
import {
  contractDocumentResponseSchema,
  documentText,
  type RichText,
} from '@pactly/contracts'
import { HttpError } from '../http-error.js'
import { storageKey } from '../storage/storage-service.js'
import { visibleContracts } from './records.js'
import { claimUpload } from './uploads.js'

export async function currentDocument(
  db: Database,
  tenantId: string,
  contractId: string,
) {
  const [contract, file] = await db.$transaction(
    async (tx) =>
      [
        await tx.contract.findFirst({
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
        await tx.contractDocumentVersion.findFirst({
          where: { tenantId, contractId, sourceType: 'pdf' },
          orderBy: { versionNumber: 'desc' },
          select: { versionNumber: true, originalFilename: true },
        }),
      ] as const,
    { isolationLevel: 'RepeatableRead' },
  )
  if (!contract) throw new HttpError(404, 'Contract not found')
  const [latest] = contract.documentVersions
  return contractDocumentResponseSchema.parse({
    contractVersion: contract.version,
    document: latest
      ? { versionNumber: latest.versionNumber, content: latest.contentJson }
      : null,
    file: file && {
      versionNumber: file.versionNumber,
      filename: file.originalFilename,
    },
  })
}

// The caller holds the contract row lock or has just inserted the contract.
export async function appendDocument(
  tx: Prisma.TransactionClient,
  tenantId: string,
  contractId: string,
  actorId: string,
  content: RichText,
  uploadId?: string,
) {
  const originalFilename =
    uploadId && (await claimUpload(tx, tenantId, actorId, uploadId))
  const latest = await tx.contractDocumentVersion.findFirst({
    where: { tenantId, contractId },
    orderBy: { versionNumber: 'desc' },
    select: { contentJson: true, versionNumber: true },
  })
  if (!uploadId && latest && isDeepStrictEqual(latest.contentJson, content))
    return
  await tx.contractDocumentVersion.create({
    data: {
      tenantId,
      contractId,
      createdById: actorId,
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      // The upload ID also identifies the stored object.
      ...(uploadId
        ? {
            id: uploadId,
            sourceType: 'pdf' as const,
            storageKey: storageKey(tenantId, uploadId),
            originalFilename,
          }
        : { sourceType: 'rich_text' as const }),
      processingStatus: 'completed',
      contentJson: content,
      contentText: documentText(content),
    },
  })
}
