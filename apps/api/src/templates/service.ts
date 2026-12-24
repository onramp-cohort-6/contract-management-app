import type { TemplateSummary } from '@pactly/contracts'
import type { Database, Prisma } from '@pactly/database'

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

export function createTemplateService(db: Database) {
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
  }
}
