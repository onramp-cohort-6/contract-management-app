import { buffer } from 'node:stream/consumers'
import type { Database, Prisma } from '@pactly/database'
import { ExtractionError, extractPdfText } from '../documents/pdf-text.js'
import type { createStorage } from '../storage/storage-service.js'

// A retry starts a new attempt. Work of an earlier attempt no longer matches the
// version, so it cannot change its status or text.
export type ExtractionTarget = {
  tenantId: string
  versionId: string
  attempt: number
}

// Deleted templates and organizations are skipped, including when the deletion
// happens while a job is waiting or running.
const unfinished = {
  sourceType: 'pdf',
  processingStatus: { in: ['pending', 'processing'] },
  template: { deletedAt: null, organization: { deletedAt: null } },
} satisfies Prisma.TemplateDocumentVersionWhereInput

export function createExtractionService(
  db: Database,
  storage: Pick<ReturnType<typeof createStorage>, 'getObject'>,
  extract: (data: Uint8Array) => Promise<string[]> = extractPdfText,
) {
  return {
    // Safe to repeat: only an unfinished version is processed, and its pages
    // are saved together with the completed status.
    async process({
      tenantId,
      versionId,
      attempt,
    }: ExtractionTarget): Promise<void> {
      const target = {
        ...unfinished,
        tenantId,
        id: versionId,
        extractionAttempt: attempt,
      }
      const { count } = await db.templateDocumentVersion.updateMany({
        where: target,
        data: { processingStatus: 'processing' },
      })
      if (!count) return
      const object = await storage.getObject(tenantId, versionId)
      if (!object) throw new ExtractionError('missing_file')
      const pages = await extract(await buffer(object.body))
      await db.$transaction(async (tx) => {
        // This update locks the version, so a duplicate job waits here and then
        // finds it completed or retried.
        const saved = await tx.templateDocumentVersion.updateMany({
          where: target,
          data: { processingStatus: 'completed', errorMessage: null },
        })
        if (!saved.count) return
        await tx.templateDocumentPage.createMany({
          data: pages.map((contentText, index) => ({
            tenantId,
            templateVersionId: versionId,
            pageNumber: index + 1,
            contentText,
          })),
        })
      })
    },

    async fail(
      { tenantId, versionId, attempt }: ExtractionTarget,
      error?: unknown,
    ): Promise<void> {
      await db.templateDocumentVersion.updateMany({
        where: {
          ...unfinished,
          tenantId,
          id: versionId,
          extractionAttempt: attempt,
        },
        data: {
          processingStatus: 'failed',
          errorMessage:
            error instanceof ExtractionError
              ? error.message
              : 'The text could not be extracted because of a temporary problem. Try again.',
        },
      })
    },

    async unfinished(): Promise<ExtractionTarget[]> {
      const versions = await db.templateDocumentVersion.findMany({
        where: unfinished,
        orderBy: { createdAt: 'asc' },
        take: 500,
        select: { tenantId: true, id: true, extractionAttempt: true },
      })
      return versions.map(({ tenantId, id, extractionAttempt }) => ({
        tenantId,
        versionId: id,
        attempt: extractionAttempt,
      }))
    },
  }
}
