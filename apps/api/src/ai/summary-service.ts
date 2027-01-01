import { createHash } from 'node:crypto'
import {
  aiSummaryQuerySchema,
  aiSummaryRequestResponseSchema,
  aiSummaryResponseSchema,
  aiSummaryResultSchema,
  requestAISummarySchema,
  type AISummaryQuery,
  type AISummaryRequest,
} from '@pactly/contracts'
import { type Database, Prisma } from '@pactly/database'
import { contractWriters } from '../contracts/service.js'
import { HttpError } from '../http-error.js'
import { withOrganizationRole } from '../organizations/transactions.js'
import {
  activeAnalysisStatuses,
  analysisState,
  analysisStateSelect,
  clearedLease,
  databaseTime,
  deadlinePassed,
  findDocument,
  lockAnalysisContract,
  newestAnalysis,
  requesterCanWrite,
  type AnalysisTransaction,
} from './analysis-records.js'

const kind = 'summary' as const
function summaryRequestDigest(contractId: string, request: AISummaryRequest) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        contractId.toLowerCase(),
        request.documentVersionId,
        kind,
        request.action,
        request.action === 'retry' ? request.failedAnalysisId : null,
      ]),
    )
    .digest('hex')
}
const writeAccess = { roles: contractWriters, lock: 'share' as const }
const completedSelect = {
  ...analysisStateSelect,
  result: true,
  provider: true,
  model: true,
  modelDigest: true,
  promptVersion: true,
} satisfies Prisma.AiAnalysisSelect

function documentScope(tenantId: string, contractDocumentId: string) {
  return { tenantId, contractDocumentId, kind }
}

async function readReceipt(
  tx: AnalysisTransaction,
  key: { tenantId: string; requestedById: string; requestId: string },
  digest: string,
) {
  const receipt = await tx.aiAnalysisRequest.findUnique({
    where: { tenantId_requestedById_requestId: key },
    select: { requestDigest: true, analysis: { select: analysisStateSelect } },
  })
  if (!receipt) return undefined
  if (receipt.requestDigest !== digest) {
    throw new HttpError(
      409,
      'This AI request already has different details',
      'ai_request_conflict',
    )
  }
  return aiSummaryRequestResponseSchema.parse({
    analysis: analysisState(receipt.analysis),
  })
}

async function requireContract(
  tx: AnalysisTransaction,
  tenantId: string,
  contractId: string,
  mode: 'share' | 'update',
) {
  if (!(await lockAnalysisContract(tx, tenantId, contractId, mode))) {
    throw new HttpError(404, 'Contract not found')
  }
}

export function createSummaryService(db: Database) {
  return {
    // The caller obtains actorId from the authenticated session. Both methods
    // recheck current membership inside the same transaction as the read/write.
    async get(
      tenantId: string,
      actorId: string,
      contractId: string,
      query: AISummaryQuery = {},
    ) {
      const { documentVersionId, regenerationRequestId } =
        aiSummaryQuerySchema.parse(query)
      return withOrganizationRole(
        db,
        tenantId,
        actorId,
        { roles: ['owner', 'editor', 'viewer'], lock: 'share' },
        async (tx) => {
          await requireContract(tx, tenantId, contractId, 'share')
          const current = await findDocument(tx, tenantId, contractId)
          const document =
            documentVersionId && documentVersionId !== current?.id
              ? await findDocument(tx, tenantId, contractId, documentVersionId)
              : current
          if (!document) {
            if (documentVersionId)
              throw new HttpError(404, 'Agreement version not found')
            return aiSummaryResponseSchema.parse({
              document: null,
              latest: null,
              summary: null,
            })
          }
          const where = documentScope(tenantId, document.id)
          const [latest, completed, receipt] = await Promise.all([
            tx.aiAnalysis.findFirst({
              where,
              orderBy: newestAnalysis,
              select: analysisStateSelect,
            }),
            tx.aiAnalysis.findFirst({
              where: { ...where, status: 'completed' },
              orderBy: newestAnalysis,
              select: completedSelect,
            }),
            regenerationRequestId &&
              tx.aiAnalysisRequest.findFirst({
                where: {
                  tenantId,
                  requestedById: actorId,
                  requestId: regenerationRequestId,
                  analysis: where,
                  requestDigest: summaryRequestDigest(contractId, {
                    action: 'regenerate',
                    documentVersionId: document.id,
                    requestId: regenerationRequestId,
                  }),
                },
                select: { analysisId: true },
              }),
          ])
          const view = {
            regenerationAccepted: regenerationRequestId
              ? Boolean(receipt)
              : undefined,
            document: {
              id: document.id,
              versionNumber: document.versionNumber,
              current: document.id === current?.id,
            },
            latest: latest && analysisState(latest),
            summary: completed && {
              ...analysisState(completed),
              result: completed.result,
              provenance: {
                provider: completed.provider,
                model: completed.model,
                modelDigest: completed.modelDigest,
                promptVersion: completed.promptVersion,
              },
            },
          }
          // A historical payload can predate the current evidence requirements.
          // Keep the run state available even when the extract cannot be shown.
          const parsed = aiSummaryResponseSchema.safeParse(view)
          return parsed.success
            ? parsed.data
            : aiSummaryResponseSchema.parse({ ...view, summary: null })
        },
      )
    },

    async request(
      tenantId: string,
      actorId: string,
      contractId: string,
      input: AISummaryRequest,
    ) {
      const request = requestAISummarySchema.parse(input)
      const key = {
        tenantId,
        requestedById: actorId,
        requestId: request.requestId,
      }
      const digest = summaryRequestDigest(contractId, request)

      try {
        return await withOrganizationRole(
          db,
          tenantId,
          actorId,
          writeAccess,
          async (tx) => {
            await requireContract(tx, tenantId, contractId, 'update')
            const replay = await readReceipt(tx, key, digest)
            if (replay) return replay

            const document = await findDocument(tx, tenantId, contractId)
            if (
              !document ||
              document.processingStatus !== 'completed' ||
              !document.contentText?.trim()
            ) {
              throw new HttpError(
                422,
                'A saved agreement is required',
                'ai_document_unavailable',
              )
            }
            if (request.documentVersionId !== document.id) {
              throw new HttpError(
                409,
                'The current agreement version has changed',
                'ai_document_conflict',
              )
            }
            const where = documentScope(tenantId, document.id)
            if (request.action === 'retry') {
              const failed = await tx.aiAnalysis.findFirst({
                where: { ...where, id: request.failedAnalysisId },
                select: { status: true },
              })
              if (!failed) throw new HttpError(404, 'Analysis not found')
              if (failed.status !== 'failed') {
                throw new HttpError(
                  409,
                  'This analysis cannot be retried',
                  'ai_retry_unavailable',
                )
              }
            }

            const active = await tx.aiAnalysis.findFirst({
              where: { ...where, status: { in: [...activeAnalysisStatuses] } },
              select: {
                ...analysisStateSelect,
                requestedById: true,
                runDeadlineAt: true,
              },
            })
            const now = await databaseTime(tx)
            const authorized =
              active &&
              (await requesterCanWrite(tx, tenantId, active.requestedById))
            const expired = active && deadlinePassed(active, now)
            const current = authorized && !expired ? active : null
            if (active && !current) {
              await tx.aiAnalysis.update({
                where: { tenantId_id: { tenantId, id: active.id } },
                data: {
                  ...clearedLease,
                  ...(authorized
                    ? { status: 'failed', errorCode: 'deadline_exceeded' }
                    : { status: 'cancelled', errorCode: 'access_revoked' }),
                  finishedAt: now,
                },
              })
            }
            const cached =
              !current && request.action === 'generate'
                ? await tx.aiAnalysis.findFirst({
                    where: { ...where, status: 'completed' },
                    orderBy: newestAnalysis,
                    select: { ...analysisStateSelect, result: true },
                  })
                : null
            const reused =
              current ??
              (cached && aiSummaryResultSchema.safeParse(cached.result).success
                ? cached
                : null)
            const analysis =
              reused ??
              (await tx.aiAnalysis.create({
                data: {
                  ...where,
                  requestedById: actorId,
                  createdAt: now,
                  availableAt: now,
                },
                select: { ...analysisStateSelect, requestedById: true },
              }))
            await tx.aiAnalysisRequest.create({
              data: {
                ...key,
                analysisId: analysis.id,
                requestDigest: digest,
                createdAt: now,
              },
            })
            return aiSummaryRequestResponseSchema.parse({
              analysis: analysisState(analysis),
            })
          },
        )
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        )
          throw error
        // A receipt can race across separate contract locks. The losing
        // transaction rolls back its run before rechecking the winning receipt.
        return withOrganizationRole(
          db,
          tenantId,
          actorId,
          writeAccess,
          async (tx) => {
            await requireContract(tx, tenantId, contractId, 'share')
            const replay = await readReceipt(tx, key, digest)
            if (!replay) throw error
            return replay
          },
        )
      }
    },
  }
}
