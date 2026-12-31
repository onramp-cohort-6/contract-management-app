import { randomUUID } from 'node:crypto'
import { templateFilename } from '@pactly/contracts'
import type { Database, Prisma } from '@pactly/database'
import type { Download } from '../documents/send-file.js'
import { HttpError } from '../http-error.js'
import { withOrganizationRole } from '../organizations/transactions.js'
import type { createStorage } from '../storage/storage-service.js'
import { readAgreementPdf } from './agreement-pdf.js'
import { visibleContracts } from './records.js'

export type ContractStorage = Pick<
  ReturnType<typeof createStorage>,
  'putObject' | 'deleteObject'
> & {
  getObject(
    organizationId: string,
    objectId: string,
  ): Promise<Pick<Download, 'body' | 'contentLength'> | undefined>
}

const uploadLifetimeSeconds = 24 * 3600

function log(event: string, objectId?: string) {
  process.stderr.write(JSON.stringify({ event, objectId }) + '\n')
}

// Takes over a stored PDF for a contract version. Deleting the row means an
// upload is used once, and never while the cleanup removes it.
export async function claimUpload(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actorId: string,
  uploadId: string,
) {
  const [upload] = await tx.$queryRaw<{ originalFilename: string }[]>`
    DELETE FROM contract_uploads
    WHERE id = ${uploadId}::uuid AND tenant_id = ${tenantId}::uuid
      AND created_by = ${actorId}::uuid
      AND created_at > statement_timestamp() - make_interval(secs => ${uploadLifetimeSeconds}::double precision)
    RETURNING original_filename AS "originalFilename"
  `
  if (!upload)
    throw new HttpError(
      409,
      'The uploaded PDF is no longer available. Upload it again.',
      'contract_upload_unavailable',
    )
  return upload.originalFilename
}

export function createContractUploads(
  db: Database,
  storage: ContractStorage | undefined,
) {
  function pdfStorage() {
    if (!storage) throw new HttpError(503, 'PDF storage is not available')
    return storage
  }

  return {
    // Reads the PDF and keeps it until a contract is saved with it.
    async stage(
      tenantId: string,
      actorId: string,
      pdf: { buffer: Uint8Array; originalname: string },
      roles: Parameters<typeof withOrganizationRole>[3]['roles'],
    ) {
      const files = pdfStorage()
      const pages = await readAgreementPdf(pdf.buffer)
      const id = randomUUID()
      // Record the upload first, so the cleanup can find every stored object.
      await withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles, lock: 'share' },
        (tx) =>
          tx.contractUpload.create({
            data: {
              id,
              tenantId,
              createdById: actorId,
              originalFilename: pdf.originalname,
            },
          }),
      )
      await files.putObject(tenantId, id, pdf.buffer, 'application/pdf')
      return { uploadId: id, pages }
    },

    // Without a version, returns the newest PDF. It stays available after later
    // edits to the text.
    async download(
      tenantId: string,
      contractId: string,
      versionNumber?: number,
    ): Promise<Download> {
      const version = await db.contractDocumentVersion.findFirst({
        where: {
          tenantId,
          contractId,
          versionNumber,
          sourceType: 'pdf',
          contract: visibleContracts(tenantId),
        },
        orderBy: { versionNumber: 'desc' },
        select: { id: true, originalFilename: true },
      })
      if (!version) throw new HttpError(404, 'Contract PDF not found')
      const object = await pdfStorage().getObject(tenantId, version.id)
      if (!object) throw new Error('Stored contract PDF is missing')
      return {
        filename: templateFilename(version.originalFilename ?? '', 'pdf'),
        contentType: 'application/pdf',
        contentLength: object.contentLength,
        body: object.body,
      }
    },

    // Removes PDFs that were uploaded but never saved with a contract.
    async removeExpired() {
      const files = pdfStorage()
      const expired = await db.$queryRaw<{ id: string; tenantId: string }[]>`
        SELECT id, tenant_id AS "tenantId" FROM contract_uploads
        WHERE created_at <= statement_timestamp() - make_interval(secs => ${uploadLifetimeSeconds}::double precision)
        ORDER BY created_at LIMIT 100
      `
      for (const { id, tenantId } of expired)
        try {
          await db.$transaction(
            async (tx) => {
              // Locks the row, so a save cannot claim this PDF meanwhile. A
              // storage failure keeps the row for the next run.
              const { count } = await tx.contractUpload.deleteMany({
                where: { id, tenantId },
              })
              if (count) await files.deleteObject(tenantId, id)
            },
            { timeout: 30_000 },
          )
        } catch {
          log('contract_upload_cleanup_failed', id)
        }
    },
  }
}

export function startUploadCleanup(
  uploads: Pick<ReturnType<typeof createContractUploads>, 'removeExpired'>,
  intervalMs = 3600 * 1000,
) {
  let running: Promise<void> | undefined
  const tick = () => {
    running ??= uploads
      .removeExpired()
      .catch(() => log('contract_upload_cleanup_failed'))
      .finally(() => {
        running = undefined
      })
  }
  tick()
  const timer = setInterval(tick, intervalMs)
  return {
    async close() {
      clearInterval(timer)
      await running
    },
  }
}
