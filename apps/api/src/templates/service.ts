import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import {
  templateFilename,
  templateResponseSchema,
  type CreateTemplateRequest,
  type MembershipRole,
  type TemplateDetail,
  type TemplateSummary,
  type TemplateText,
  type UpdateTemplateRequest,
} from '@pactly/contracts'
import type { Database, Prisma } from '@pactly/database'
import { HttpError } from '../http-error.js'
import { withOrganizationRole } from '../organizations/transactions.js'
import type { createStorage } from '../storage/storage-service.js'
import type { ExtractionJobs } from './extraction-queue.js'

export const templateWriters: MembershipRole[] = ['owner', 'editor']
export const templateRemovers: MembershipRole[] = ['owner']

type Storage = Pick<
  ReturnType<typeof createStorage>,
  'putObject' | 'getObject' | 'deleteObject'
>
type PdfUpload = { buffer: Uint8Array; originalname: string }
type NewVersion = Omit<
  Prisma.TemplateDocumentVersionUncheckedCreateWithoutTemplateInput,
  'versionNumber'
>

// Storage keys, document content and processing errors stay out of this projection.
const templateSelect = {
  id: true,
  name: true,
  description: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  version: true,
  documentVersions: {
    orderBy: { versionNumber: 'desc' },
    take: 1,
    select: {
      id: true,
      versionNumber: true,
      sourceType: true,
      originalFilename: true,
      processingStatus: true,
      createdById: true,
      createdAt: true,
    },
  },
} as const satisfies Prisma.TemplateSelect

function templateResponse({
  documentVersions: [latest],
  ...template
}: Prisma.TemplateGetPayload<{
  select: typeof templateSelect
}>): TemplateSummary {
  return {
    ...template,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
    latestVersion: latest
      ? { ...latest, createdAt: latest.createdAt.toISOString() }
      : null,
  }
}

function accessibleTemplates(tenantId: string, actorId: string) {
  return {
    tenantId,
    deletedAt: null,
    organization: {
      deletedAt: null,
      memberships: { some: { userId: actorId } },
    },
  } satisfies Prisma.TemplateWhereInput
}

// Called under the exclusive organization lock shared by all template writes.
async function checkTemplateVersion(
  tx: Prisma.TransactionClient,
  tenantId: string,
  templateId: string,
  version: number,
) {
  const current = await tx.template.findFirst({
    where: { id: templateId, tenantId, deletedAt: null },
    select: { version: true, updatedAt: true },
  })
  if (!current) throw new HttpError(404, 'Template not found')
  if (current.version !== version)
    throw new HttpError(
      409,
      'This template has changed. Reload it before continuing.',
      'template_version_conflict',
    )
  return current
}

// Text templates and metadata work without storage. Only PDF transfers need it.
export function createTemplateService(
  db: Database,
  storage: Storage | undefined,
  jobs?: ExtractionJobs,
) {
  function pdfStorage() {
    if (!storage) throw new HttpError(503, 'PDF storage is not available')
    return storage
  }

  // A lost connection can hide a successful commit, so delete the object only
  // after confirming that no version refers to it. Otherwise keep an orphan.
  async function discardUpload(
    files: Storage,
    tenantId: string,
    versionId: string,
  ) {
    try {
      const saved = await db.templateDocumentVersion.findUnique({
        where: { tenantId_id: { tenantId, id: versionId } },
        select: { id: true },
      })
      if (!saved) await files.deleteObject(tenantId, versionId)
    } catch {
      process.stderr.write(
        JSON.stringify({
          event: 'template_upload_cleanup_failed',
          objectId: versionId,
        }) + '\n',
      )
    }
  }

  async function saveVersion<T>(
    tenantId: string,
    actorId: string,
    contentText: string | undefined,
    pdf: PdfUpload | undefined,
    save: (tx: Prisma.TransactionClient, version: NewVersion) => Promise<T>,
  ): Promise<T> {
    // The version ID also identifies its stored object.
    const id = randomUUID()
    const files = pdf && pdfStorage()
    try {
      // Upload before the transaction so a saved version always has its PDF
      // and the organization lock is not held during the transfer.
      const storageKey =
        files &&
        (await files.putObject(tenantId, id, pdf.buffer, 'application/pdf'))
      const saved = await withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles: templateWriters, lock: 'update' },
        (tx) =>
          save(tx, {
            id,
            sourceType: pdf ? 'pdf' : 'text',
            storageKey,
            originalFilename: pdf?.originalname,
            contentText,
            // Pasted text needs no extraction. PDFs wait for it.
            processingStatus: pdf ? 'pending' : 'completed',
            createdById: actorId,
          }),
      )
      if (pdf) jobs?.enqueue({ tenantId, versionId: id })
      return saved
    } catch (error) {
      if (files) await discardUpload(files, tenantId, id)
      throw error
    }
  }

  // Finds the latest version unless a specific one is requested.
  async function findVersion(
    tenantId: string,
    actorId: string,
    templateId: string,
    versionId?: string,
  ) {
    const template = await db.template.findFirst({
      where: { id: templateId, ...accessibleTemplates(tenantId, actorId) },
      select: {
        ...templateSelect,
        documentVersions: {
          ...templateSelect.documentVersions,
          where: { id: versionId },
          select: {
            ...templateSelect.documentVersions.select,
            contentText: true,
          },
        },
      },
    })
    if (!template) throw new HttpError(404, 'Template not found')
    return template
  }

  return {
    async list(tenantId: string, actorId: string): Promise<TemplateSummary[]> {
      const templates = await db.template.findMany({
        where: accessibleTemplates(tenantId, actorId),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: templateSelect,
      })
      return templates.map(templateResponse)
    },

    async get(
      tenantId: string,
      actorId: string,
      templateId: string,
    ): Promise<TemplateDetail> {
      const template = await findVersion(tenantId, actorId, templateId)
      return {
        template: templateResponse(template),
        contentText: template.documentVersions[0]?.contentText ?? null,
      }
    },

    async download(
      tenantId: string,
      actorId: string,
      templateId: string,
      versionId?: string,
    ) {
      const {
        name,
        documentVersions: [version],
      } = await findVersion(tenantId, actorId, templateId, versionId)
      if (!version)
        throw new HttpError(
          404,
          versionId ? 'Template version not found' : 'Template has no document',
        )
      if (version.sourceType !== 'pdf') {
        const text = Buffer.from(version.contentText ?? '')
        return {
          filename: templateFilename(name, 'txt'),
          contentType: 'text/plain; charset=utf-8',
          contentLength: text.length,
          body: Readable.from([text]),
        }
      }
      const object = await pdfStorage().getObject(tenantId, version.id)
      if (!object) throw new Error('Stored template PDF is missing')
      return {
        filename: templateFilename(version.originalFilename ?? name, 'pdf'),
        contentType: 'application/pdf',
        contentLength: object.contentLength,
        body: object.body,
      }
    },

    async text(
      tenantId: string,
      actorId: string,
      templateId: string,
      versionId?: string,
    ): Promise<TemplateText> {
      const {
        documentVersions: [version],
      } = await findVersion(tenantId, actorId, templateId, versionId)
      if (version?.sourceType !== 'pdf')
        throw new HttpError(404, 'Template PDF not found')
      const { processingStatus, errorMessage } =
        await db.templateDocumentVersion.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: version.id } },
          select: { processingStatus: true, errorMessage: true },
        })
      // Pages never change once the version is completed.
      const pages =
        processingStatus === 'completed'
          ? await db.templateDocumentPage.findMany({
              where: { tenantId, templateVersionId: version.id },
              orderBy: { pageNumber: 'asc' },
            })
          : []
      return {
        versionId: version.id,
        versionNumber: version.versionNumber,
        processingStatus,
        error: processingStatus === 'failed' ? errorMessage : null,
        pages: pages.map(({ pageNumber, contentText }) => ({
          pageNumber,
          text: contentText,
        })),
      }
    },

    // Queues the latest PDF again after a failure.
    async retryExtraction(
      tenantId: string,
      actorId: string,
      templateId: string,
    ): Promise<void> {
      const {
        documentVersions: [version],
      } = await findVersion(tenantId, actorId, templateId)
      if (version?.sourceType !== 'pdf')
        throw new HttpError(404, 'Template PDF not found')
      if (version.processingStatus !== 'failed')
        throw new HttpError(409, 'Text extraction has not failed')
      const target = { tenantId, versionId: version.id }
      // Remove the failed job first. While it exists, the worker would mark
      // the version as failed again.
      try {
        if (!jobs) throw new Error('No extraction queue')
        await jobs.reset(target)
      } catch {
        throw new HttpError(503, 'Text extraction is not available')
      }
      await withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles: templateWriters, lock: 'share' },
        (tx) =>
          tx.templateDocumentVersion.updateMany({
            where: {
              tenantId,
              id: version.id,
              processingStatus: 'failed',
              template: { deletedAt: null },
            },
            data: { processingStatus: 'pending', errorMessage: null },
          }),
      )
      jobs.enqueue(target)
    },

    create(
      tenantId: string,
      actorId: string,
      input: CreateTemplateRequest,
      pdf?: PdfUpload,
    ): Promise<{ template: TemplateSummary }> {
      const contentText =
        input.sourceType === 'text' ? input.contentText : undefined
      return saveVersion(
        tenantId,
        actorId,
        contentText,
        pdf,
        async (tx, version) => {
          const template = await tx.template.create({
            data: {
              tenantId,
              name: input.name,
              description: input.description,
              createdById: actorId,
              documentVersions: { create: { ...version, versionNumber: 1 } },
            },
            select: templateSelect,
          })
          return templateResponseSchema.parse({
            template: templateResponse(template),
          })
        },
      )
    },

    update(
      tenantId: string,
      actorId: string,
      templateId: string,
      input: UpdateTemplateRequest,
      pdf?: PdfUpload,
    ): Promise<{ template: TemplateSummary }> {
      const { name, description, contentText, version: expectedVersion } = input
      return saveVersion(
        tenantId,
        actorId,
        contentText,
        pdf,
        async (tx, version) => {
          const current = await checkTemplateVersion(
            tx,
            tenantId,
            templateId,
            expectedVersion,
          )
          const latest = await tx.templateDocumentVersion.findFirst({
            where: { tenantId, templateId },
            orderBy: { versionNumber: 'desc' },
            select: { versionNumber: true, contentText: true },
          })
          const contentChanged =
            pdf ||
            (contentText !== undefined && contentText !== latest?.contentText)
          const template = await tx.template.update({
            where: { tenantId_id: { tenantId, id: templateId } },
            data: {
              name,
              description,
              version: { increment: 1 },
              updatedAt: new Date(
                Math.max(Date.now(), current.updatedAt.getTime() + 1),
              ),
              documentVersions: contentChanged
                ? {
                    create: {
                      ...version,
                      versionNumber: (latest?.versionNumber ?? 0) + 1,
                    },
                  }
                : undefined,
            },
            select: templateSelect,
          })
          return templateResponseSchema.parse({
            template: templateResponse(template),
          })
        },
      )
    },

    // Versions and their stored files are retained.
    remove(
      tenantId: string,
      actorId: string,
      templateId: string,
      version: number,
    ): Promise<void> {
      return withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles: templateRemovers, lock: 'update' },
        async (tx) => {
          await checkTemplateVersion(tx, tenantId, templateId, version)
          await tx.template.update({
            where: { tenantId_id: { tenantId, id: templateId } },
            data: { deletedAt: new Date(), version: { increment: 1 } },
          })
        },
      )
    },
  }
}
