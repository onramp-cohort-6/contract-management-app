import { randomInt, randomUUID } from 'node:crypto'
import {
  aiAnalysisFailureSchema,
  aiModelProvenanceSchema,
  aiSummaryResultSchema,
  type AIAnalysisCancellation,
  type AIAnalysisFailure,
  type AIModelProvenance,
  type AISummaryResult,
} from '@pactly/contracts'
import type { Database, Prisma } from '@pactly/database'
import { lockOrganization } from '../organizations/transactions.js'
import {
  activeAnalysisStatuses,
  clearedLease,
  databaseTime,
  deadlinePassed,
  firstClaimMs,
  findDocument,
  lockAnalysisContract,
  requesterCanWrite,
  type AnalysisTarget,
  type AnalysisTransaction,
} from './analysis-records.js'
import { verifySummaryEvidence } from './summary-source.js'

const leaseMs = 60_000
const attemptMs = 660_000
const runMs = 1_350_000

const executionSelect = {
  id: true,
  status: true,
  requestedById: true,
  contractDocumentId: true,
  availableAt: true,
  createdAt: true,
  startedAt: true,
  attempt: true,
  maxAttempts: true,
  runDeadlineAt: true,
  executionToken: true,
  leaseExpiresAt: true,
  attemptDeadlineAt: true,
} satisfies Prisma.AiAnalysisSelect

type Run = Prisma.AiAnalysisGetPayload<{ select: typeof executionSelect }>
type ExecutionOwner = AnalysisTarget &
  Readonly<{ attempt: number; executionToken: string }>
type ExecutionAction = (
  tx: AnalysisTransaction,
  run: Run,
  now: Date,
  source: string,
) => Promise<void>

function analysisKey({ tenantId, analysisId }: AnalysisTarget) {
  return { tenantId, id: analysisId }
}

function expireAt(now: Date, duration: number, ceiling: Date) {
  return new Date(Math.min(now.getTime() + duration, ceiling.getTime()))
}

function ownsLease(run: Run, owner: ExecutionOwner, now: Date) {
  return (
    run.status === 'processing' &&
    run.attempt === owner.attempt &&
    run.executionToken === owner.executionToken &&
    run.leaseExpiresAt !== null &&
    run.leaseExpiresAt > now
  )
}

// Lock the analysis after its parents, before sampling the database clock.
// A waiting executor must observe the new owner or expiry after contention.
export function createAnalysisExecution(db: Database) {
  async function withRun<T>(
    target: AnalysisTarget,
    act: (
      tx: AnalysisTransaction,
      run: Run,
      now: Date,
      source: string,
    ) => Promise<T>,
    eligible: (run: Run, now: Date) => boolean,
  ): Promise<T | null> {
    const { tenantId } = target
    const key = analysisKey(target)
    return db.$transaction(
      async (tx) => {
        const organization = await lockOrganization(tx, tenantId, 'share')
        const initial = await tx.aiAnalysis.findUnique({
          where: { tenantId_id: key },
          select: { contractDocument: { select: { contractId: true } } },
        })
        if (!initial) return null
        const { contractId } = initial.contractDocument
        const contract =
          organization &&
          (await lockAnalysisContract(tx, tenantId, contractId, 'update'))
        await tx.$queryRaw`
          SELECT id FROM ai_analyses
          WHERE tenant_id = ${tenantId}::uuid AND id = ${key.id}::uuid
          FOR UPDATE
        `
        const run = await tx.aiAnalysis.findUnique({
          where: { tenantId_id: key },
          select: executionSelect,
        })
        if (!run || (run.status !== 'pending' && run.status !== 'processing'))
          return null

        const writer =
          Boolean(contract) &&
          (await requesterCanWrite(tx, tenantId, run.requestedById))
        const document = writer
          ? await findDocument(tx, tenantId, contractId)
          : null
        const now = await databaseTime(tx)
        if (!eligible(run, now)) return null
        const source =
          document?.id === run.contractDocumentId &&
          document.processingStatus === 'completed'
            ? document.contentText
            : null
        if (!source?.trim()) {
          const errorCode: AIAnalysisCancellation =
            !organization || (contract && !writer)
              ? 'access_revoked'
              : 'source_changed'
          // Deleted parents can no longer be locked by the active-resource
          // helpers. This conditional update also handles competing cancellations.
          await tx.aiAnalysis.updateMany({
            where: { ...key, status: { in: [...activeAnalysisStatuses] } },
            data: {
              ...clearedLease,
              status: 'cancelled',
              finishedAt: now,
              errorCode,
            },
          })
          return null
        }
        return act(tx, run, now, source)
      },
      { isolationLevel: 'ReadCommitted' },
    )
  }

  async function stopOrRetry(
    tx: AnalysisTransaction,
    target: AnalysisTarget,
    run: Run,
    now: Date,
    errorCode: AIAnalysisFailure,
    retry: boolean,
  ) {
    const availableAt =
      retry && run.attempt < run.maxAttempts
        ? new Date(now.getTime() + randomInt(15_000, 30_001))
        : null
    const canRetry =
      availableAt && run.runDeadlineAt && availableAt < run.runDeadlineAt
    const data = canRetry
      ? { status: 'pending' as const, availableAt }
      : {
          status: 'failed' as const,
          finishedAt: now,
          errorCode: availableAt ? 'deadline_exceeded' : errorCode,
        }
    await tx.aiAnalysis.update({
      where: { tenantId_id: analysisKey(target) },
      data: { ...clearedLease, ...data },
    })
    return data.status
  }

  async function asOwner(owner: ExecutionOwner, act: ExecutionAction) {
    return (
      (await withRun(
        owner,
        async (tx, run, now, source) => {
          await act(tx, run, now, source)
          return true
        },
        (run, now) => ownsLease(run, owner, now),
      )) ?? false
    )
  }

  return {
    async claim(target: AnalysisTarget, expectedAttempt?: number) {
      return withRun(
        target,
        async (tx, run, now, contentText) => {
          const runDeadlineAt =
            run.runDeadlineAt ?? new Date(now.getTime() + runMs)
          if (deadlinePassed(run, now) || run.attempt >= run.maxAttempts) {
            await stopOrRetry(tx, target, run, now, 'deadline_exceeded', false)
            return null
          }
          // BullMQ enforces global concurrency in Redis. Serialize claims in
          // PostgreSQL as well so Redis loss cannot start a second lease.
          const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(97156200, 1) AS locked
          `
          if (
            !locked ||
            (await tx.aiAnalysis.findFirst({
              where: { status: 'processing' },
              select: { id: true },
            }))
          )
            return null
          const attemptDeadlineAt = expireAt(now, attemptMs, runDeadlineAt)
          const leaseExpiresAt = expireAt(now, leaseMs, attemptDeadlineAt)
          const executionToken = randomUUID()
          const attempt = run.attempt + 1
          await tx.aiAnalysis.update({
            where: { tenantId_id: analysisKey(target) },
            data: {
              status: 'processing',
              attempt,
              executionToken,
              leaseExpiresAt,
              startedAt: run.startedAt ?? now,
              attemptDeadlineAt,
              runDeadlineAt,
            },
          })
          return {
            ...target,
            executionToken,
            attempt,
            leaseExpiresAt,
            attemptDeadlineAt,
            attemptBudgetMs: attemptDeadlineAt.getTime() - now.getTime(),
            runDeadlineAt,
            documentVersionId: run.contractDocumentId,
            contentText,
          }
        },
        (run, now) =>
          run.status === 'pending' &&
          run.availableAt <= now &&
          (expectedAttempt === undefined ||
            expectedAttempt === run.attempt + 1),
      )
    },

    async renew(owner: ExecutionOwner) {
      return withRun(
        owner,
        async (tx, run, now) => {
          // A processing row always has an attempt deadline by constraint.
          if (!run.attemptDeadlineAt) return null
          const leaseExpiresAt = expireAt(now, leaseMs, run.attemptDeadlineAt)
          await tx.aiAnalysis.update({
            where: { tenantId_id: analysisKey(owner) },
            data: { leaseExpiresAt },
          })
          return leaseExpiresAt
        },
        (run, now) => ownsLease(run, owner, now),
      )
    },

    async complete(
      owner: ExecutionOwner,
      output: AISummaryResult,
      metadata: AIModelProvenance,
    ) {
      const result = aiSummaryResultSchema.parse(output)
      const provenance = aiModelProvenanceSchema.parse(metadata)
      return (
        (await withRun(
          owner,
          async (tx, run, _now, source) => {
            verifySummaryEvidence(run.contractDocumentId, source, result)
            // Evidence validation takes time. Check ownership and all deadlines
            // again at the write, using the database clock instead of the host clock.
            const count = await tx.$executeRaw`
          UPDATE ai_analyses SET
            status = 'completed', finished_at = clock_timestamp(),
            execution_token = NULL, lease_expires_at = NULL, attempt_deadline_at = NULL,
            provider = ${provenance.provider}, model = ${provenance.model},
            model_digest = ${provenance.modelDigest}, prompt_version = ${provenance.promptVersion},
            result = ${JSON.stringify(result)}::jsonb
          WHERE tenant_id = ${owner.tenantId}::uuid AND id = ${owner.analysisId}::uuid
            AND contract_document_id = ${run.contractDocumentId}::uuid
            AND status = 'processing' AND attempt = ${owner.attempt}
            AND execution_token = ${owner.executionToken}::uuid
            AND clock_timestamp() < LEAST(lease_expires_at, attempt_deadline_at, run_deadline_at)
        `
            return count === 1
          },
          (run, now) => ownsLease(run, owner, now),
        )) ?? false
      )
    },

    async fail(owner: ExecutionOwner, failure: AIAnalysisFailure) {
      const code = aiAnalysisFailureSchema.parse(failure)
      return asOwner(owner, async (tx, run, now) => {
        const retry =
          code === 'provider_timeout' || code === 'provider_unavailable'
        await stopOrRetry(tx, owner, run, now, code, retry)
      })
    },

    async recover(target: AnalysisTarget) {
      return withRun(
        target,
        (tx, run, now) => {
          const expired = deadlinePassed(run, now)
          return stopOrRetry(
            tx,
            target,
            run,
            now,
            expired ? 'deadline_exceeded' : 'execution_expired',
            !expired,
          )
        },
        (run, now) =>
          Boolean(
            (run.status === 'processing' &&
              run.leaseExpiresAt &&
              run.leaseExpiresAt <= now) ||
            (run.status === 'pending' && deadlinePassed(run, now)),
          ),
      )
    },

    // Scheduler-only lookups contain job identifiers and attempt numbers.
    async schedules() {
      return db.$queryRaw<(AnalysisTarget & { attempt: number })[]>`
        SELECT tenant_id AS "tenantId", id AS "analysisId", attempt + 1 AS attempt
        FROM ai_analyses
        WHERE kind = 'summary' AND status = 'pending'
          AND available_at <= statement_timestamp()
          AND coalesce(run_deadline_at, created_at + ${firstClaimMs}::integer * INTERVAL '1 millisecond') > statement_timestamp()
        ORDER BY available_at, id LIMIT 100
      `
    },

    async interrupted() {
      return db.$queryRaw<AnalysisTarget[]>`
        (SELECT tenant_id AS "tenantId", id AS "analysisId"
         FROM ai_analyses
         WHERE kind = 'summary' AND status = 'processing' AND lease_expires_at <= statement_timestamp()
         ORDER BY lease_expires_at, id LIMIT 100)
        UNION ALL
        (SELECT tenant_id AS "tenantId", id AS "analysisId"
         FROM ai_analyses
         WHERE kind = 'summary' AND status = 'pending' AND available_at <= statement_timestamp()
           AND coalesce(run_deadline_at, created_at + ${firstClaimMs}::integer * INTERVAL '1 millisecond') <= statement_timestamp()
         ORDER BY available_at, id LIMIT 100)
      `
    },
  }
}

export type AnalysisExecution = ReturnType<typeof createAnalysisExecution>
