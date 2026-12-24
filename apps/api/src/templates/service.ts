import { randomUUID } from 'node:crypto'
import {
  templateResponseSchema,
  type CreateTemplateRequest,
  type TemplateSummary,
} from '@pactly/contracts'
import type { Database, Prisma } from '@pactly/database'
import { withOrganizationRole } from '../organizations/transactions.js'
import type { createStorage } from '../storage/storage-service.js'

type Storage = Pick<
  ReturnType<typeof createStorage>,
  'putObject' | 'deleteObject'
>

// Storage keys, document content and processing errors stay out of this projection.
const templateSelect = {
  id: true,
  name: true,
  description: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  versions: {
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
  versions: [latest],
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

export function createTemplateService(db: Database, storage: Storage) {
  // A lost connection can hide a successful commit, so delete the object only
  // after confirming that no version refers to it. Otherwise keep an orphan.
  async function discardUpload(tenantId: string, versionId: string) {
    try {
      const saved = await db.templateVersion.findUnique({
        where: { tenantId_id: { tenantId, id: versionId } },
        select: { id: true },
      })
      if (!saved) await storage.deleteObject(tenantId, versionId)
    } catch {
      process.stderr.write(
        JSON.stringify({
          event: 'template_upload_cleanup_failed',
          objectId: versionId,
        }) + '\n',
      )
    }
  }

  return {
    async list(tenantId: string, actorId: string): Promise<TemplateSummary[]> {
      const templates = await db.template.findMany({
        where: {
          tenantId,
          deletedAt: null,
          organization: {
            deletedAt: null,
            memberships: { some: { userId: actorId } },
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: templateSelect,
      })
      return templates.map(templateResponse)
    },

    async create(
      tenantId: string,
      actorId: string,
      input: CreateTemplateRequest,
      pdf?: { buffer: Uint8Array; originalname: string },
    ): Promise<{ template: TemplateSummary }> {
      // The version ID also identifies its stored object.
      const versionId = randomUUID()
      try {
        // Upload before the transaction so a saved version always has its PDF
        // and the organization lock is not held during the transfer.
        const storageKey =
          pdf &&
          (await storage.putObject(
            tenantId,
            versionId,
            pdf.buffer,
            'application/pdf',
          ))
        return await withOrganizationRole(
          db,
          tenantId,
          actorId,
          { roles: ['owner', 'editor'], lock: 'update' },
          async (tx) => {
            const template = await tx.template.create({
              data: {
                tenantId,
                name: input.name,
                description: input.description,
                createdById: actorId,
                versions: {
                  create: {
                    id: versionId,
                    versionNumber: 1,
                    sourceType: input.sourceType,
                    storageKey,
                    originalFilename: pdf?.originalname,
                    contentText:
                      input.sourceType === 'text'
                        ? input.contentText
                        : undefined,
                    // Pasted text needs no extraction. PDFs wait for it.
                    processingStatus:
                      input.sourceType === 'text' ? 'completed' : 'pending',
                    createdById: actorId,
                  },
                },
              },
              select: templateSelect,
            })
            return templateResponseSchema.parse({
              template: templateResponse(template),
            })
          },
        )
      } catch (error) {
        if (pdf) await discardUpload(tenantId, versionId)
        throw error
      }
    },
  }
}
