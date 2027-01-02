import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import {
  createContractRequestSchema,
  type AIModelProvenance,
  type AISummaryResult,
  type RichText,
} from '@pactly/contracts'
import { createDatabase } from '@pactly/database'
import { createAnalysisExecution } from '../src/ai/analysis-execution.js'
import { prepareAgreementSource, verifyQuotation } from '../src/ai/source.js'
import {
  extractClaim,
  summarySource,
  verifySummaryEvidence,
} from '../src/ai/summary-source.js'
import { createSummaryService } from '../src/ai/summary-service.js'
import { createContractService } from '../src/contracts/service.js'
import { withOrganizationOwner } from '../src/organizations/transactions.js'
import { waitForBlockedTransaction } from './lock-wait.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)

const text = 'Payment is due within 30 days, unless disputed.'
const document = (value = text): RichText => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
})

function result(versionId: string, value = text): AISummaryResult {
  const citation = verifyQuotation(prepareAgreementSource(versionId, value), {
    segmentId: 's-1',
    quote: value,
  })
  assert(citation)
  return {
    schemaVersion: 1,
    sections: [
      {
        key: 'payment',
        status: 'supported',
        claims: [{ text: value, citations: [citation] }],
      },
    ],
  }
}

const provenance: AIModelProvenance = {
  provider: 'ollama',
  model: 'qwen3.5:4b-q4_K_M',
  modelDigest: 'a'.repeat(64),
  promptVersion: 'summary-v1',
}
const input = (
  documentVersionId: string,
  action: 'generate' | 'regenerate' = 'generate',
) => ({ documentVersionId, action, requestId: randomUUID() })

test('AI analysis persistence with PostgreSQL', async (t) => {
  const db = createDatabase(url)
  const summaries = createSummaryService(db)
  const execution = createAnalysisExecution(db)
  const contracts = createContractService(db)
  const prefix = `ai-persistence-${randomUUID()}`
  const orgs: string[] = []

  async function organization() {
    const { id } = await db.organization.create({
      data: { name: 'AI persistence test' },
    })
    orgs.push(id)
    return id
  }

  async function createAgreement(
    tenantId: string,
    owner: string,
    value: RichText | undefined = document(),
  ) {
    const { contract } = await contracts.create(
      tenantId,
      owner,
      createContractRequestSchema.parse({
        title: 'Services',
        counterparty: 'Synthetic company',
        document: value,
      }),
    )
    return contract
  }

  async function fixture(value = document()) {
    const tenantId = await organization()
    const users = await Promise.all(
      ['owner', 'editor', 'viewer'].map(
        async (role) =>
          (
            await db.user.create({
              data: {
                email: `${prefix}-${randomUUID()}@example.test`,
                name: role,
                passwordHash: 'unused',
              },
            })
          ).id,
      ),
    )
    const [owner, editor, viewer] = users
    await db.membership.createMany({
      data: [
        { tenantId, userId: owner, role: 'owner' },
        { tenantId, userId: editor, role: 'editor' },
        { tenantId, userId: viewer, role: 'viewer' },
      ],
    })
    const contract = await createAgreement(tenantId, owner, value)
    const current = await summaries.get(tenantId, owner, contract.id)
    assert(current.document)
    return {
      tenantId,
      owner,
      editor,
      viewer,
      contract,
      versionId: current.document.id,
    }
  }

  async function requeueNow(analysisId: string) {
    await db.$executeRaw`
      UPDATE ai_analyses SET available_at = clock_timestamp()
      WHERE id = ${analysisId}::uuid AND status = 'pending'
    `
  }

  t.after(async () => {
    try {
      const where = { tenantId: { in: orgs } }
      await db.$transaction([
        db.aiAnalysisRequest.deleteMany({ where }),
        db.aiAnalysis.deleteMany({ where }),
        db.contractDocumentVersion.deleteMany({ where }),
        db.contractStatusHistory.deleteMany({ where }),
        db.contract.deleteMany({ where }),
        db.membership.deleteMany({ where }),
        db.organization.deleteMany({ where: { id: { in: orgs } } }),
        db.user.deleteMany({ where: { email: { startsWith: prefix } } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })

  await t.test(
    'regeneration acknowledgement is read-only and scoped to the original actor, action and version',
    async () => {
      const { tenantId, owner, editor, contract, versionId } = await fixture()
      const intent = input(versionId, 'regenerate')
      const query = { regenerationRequestId: intent.requestId }
      const read = (actor: string, request = query) =>
        summaries.get(tenantId, actor, contract.id, request)
      assert.equal((await read(owner)).regenerationAccepted, false)
      const { analysis } = await summaries.request(
        tenantId,
        owner,
        contract.id,
        intent,
      )
      assert.equal((await read(owner)).regenerationAccepted, true)
      assert.equal((await read(editor)).regenerationAccepted, false)
      const generate = input(versionId)
      await summaries.request(tenantId, owner, contract.id, generate)
      assert.equal(
        (await read(owner, { regenerationRequestId: generate.requestId }))
          .regenerationAccepted,
        false,
      )
      const lease = await execution.claim({ tenantId, analysisId: analysis.id })
      assert(lease)
      await execution.complete(lease, result(versionId), provenance)
      assert.equal((await read(owner)).regenerationAccepted, true)
      await contracts.update(tenantId, owner, contract.id, {
        version: contract.version,
        document: document('Revised payment terms'),
      })
      assert.equal((await read(owner)).regenerationAccepted, false)
    },
  )

  await t.test(
    'an empty historical completion cannot hide current work or satisfy a fresh generation request',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const request = (intent: ReturnType<typeof input>) =>
        summaries.request(tenantId, owner, contract.id, intent)
      const original = input(versionId)
      const { analysis } = await request(original)
      const lease = await execution.claim({ tenantId, analysisId: analysis.id })
      assert(lease)
      assert.equal(
        await execution.complete(lease, result(versionId), provenance),
        true,
      )
      await db.aiAnalysis.update({
        where: { id: analysis.id },
        data: {
          result: {
            schemaVersion: 1,
            sections: [{ key: 'payment', status: 'not_found', claims: [] }],
          },
        },
      })
      const view = await summaries.get(tenantId, owner, contract.id)
      assert.equal(view.summary, null)
      assert.equal(view.latest?.id, analysis.id)
      const fresh = await request(input(versionId))
      assert.equal(fresh.analysis.status, 'pending')
      assert.equal(
        (await summaries.get(tenantId, owner, contract.id)).latest?.id,
        fresh.analysis.id,
      )
      assert.equal((await request(original)).analysis.id, analysis.id)
    },
  )

  await t.test(
    'publication rejects invented claims, wrong segment IDs and clipped qualifications',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const { analysis } = await summaries.request(
        tenantId,
        owner,
        contract.id,
        input(versionId),
      )
      const lease = await execution.claim({ tenantId, analysisId: analysis.id })
      assert(lease)
      const wrong = result(versionId)
      wrong.sections[0].claims[0].text = text.replace('30', '60')
      const misplaced = result(versionId)
      misplaced.sections[0].claims[0].citations[0].segmentId = 's-999'
      for (const invalid of [
        wrong,
        misplaced,
        result(versionId, 'Payment is due within 30 days'),
      ]) {
        await assert.rejects(execution.complete(lease, invalid, provenance))
      }
      assert.equal(
        (await summaries.get(tenantId, owner, contract.id)).summary,
        null,
      )
      assert.equal(
        await execution.complete(lease, result(versionId), provenance),
        true,
      )
    },
  )

  await t.test(
    'publication requires the whole labelled liability exception',
    async () => {
      const cap = 'Liability is capped at USD 500.'
      for (const label of [
        '(a)',
        'a)',
        '(ii)',
        '(1)',
        '1.1',
        'a.',
        '1.1(a)',
        '2.3(b)(ii)',
      ]) {
        const value = cap + '\n' + label + ' Except for fraud.'
        const { tenantId, owner, contract, versionId } = await fixture(
          document(value),
        )
        const { analysis } = await summaries.request(
          tenantId,
          owner,
          contract.id,
          input(versionId),
        )
        const lease = await execution.claim({
          tenantId,
          analysisId: analysis.id,
        })
        assert(lease)
        const clipped = result(versionId, cap + '\n')
        clipped.sections[0].key = 'liability'
        clipped.sections[0].claims[0].text = cap
        await assert.rejects(
          execution.complete(lease, clipped, provenance),
          /citation does not match/,
          label,
        )
        const full = result(versionId, value)
        full.sections[0].key = 'liability'
        assert.equal(
          await execution.complete(lease, full, provenance),
          true,
          label,
        )
      }
    },
  )

  await t.test(
    'ordinary labelled clauses and numbered headings keep their boundaries',
    () => {
      const cap = 'Liability is capped at USD 500.'
      for (const label of [
        '(a)',
        'a)',
        '(ii)',
        '(1)',
        '1.1',
        'a.',
        '1.1(a)',
        '2.3(b)(ii)',
        '2.',
      ]) {
        const next = label + ' The client shall pay USD 100.'
        const { clauses } = summarySource(randomUUID(), cap + '\n' + next)
        assert.deepEqual(
          clauses.map((c) => c.text.trim()),
          [cap, next],
        )
      }
      const heading = '1.1 Payment Terms'
      const { clauses } = summarySource(
        randomUUID(),
        cap + '\n' + heading + '\nPayment is due on receipt.',
      )
      assert.equal(clauses[1].section?.title, heading)
      assert.equal(clauses[1].text, heading + '\nPayment is due on receipt.')
    },
  )

  await t.test(
    'verification starts at the first cited fragment and checks every UTF-16 range',
    () => {
      const id = randomUUID()
      const value =
        ' '.repeat(900) + 'Liability for ' + '漢'.repeat(600) + ' is capped.'
      const { source, clauses } = summarySource(id, value)
      const claim = extractClaim(source, clauses)
      assert.equal(source.segments[0].text.trim(), '')
      assert.equal(claim.citations[0].segmentId, 's-2')
      assert.ok(claim.citations.length > 1)
      for (const citation of claim.citations) {
        assert.equal(
          value.slice(citation.startOffset, citation.endOffset),
          citation.quote,
        )
      }
      const evidence: AISummaryResult = {
        schemaVersion: 1,
        sections: [{ key: 'liability', status: 'supported', claims: [claim] }],
      }
      verifySummaryEvidence(id, value, evidence)
      claim.citations[1].startOffset++
      assert.throws(
        () => verifySummaryEvidence(id, value, evidence),
        /citation does not match/,
      )
    },
  )

  await t.test(
    'the lease must still be valid once the publication row lock is acquired',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const { analysis } = await summaries.request(
        tenantId,
        owner,
        contract.id,
        input(versionId),
      )
      const lease = await execution.claim({ tenantId, analysisId: analysis.id })
      assert(lease)
      await db.$executeRaw`UPDATE ai_analyses SET lease_expires_at = clock_timestamp() + interval '1 second' WHERE id = ${analysis.id}::uuid`
      let publication: Promise<boolean> | undefined
      await db.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`
        await tx.$queryRaw`SELECT id FROM ai_analyses WHERE id = ${analysis.id}::uuid FOR UPDATE`
        publication = execution.complete(lease, result(versionId), provenance)
        await waitForBlockedTransaction(db, pid)
        await tx.$executeRaw`SELECT pg_sleep(1.1)`
      })
      assert.equal(await publication, false)
      assert.equal(
        (await summaries.get(tenantId, owner, contract.id)).summary,
        null,
      )
      assert.equal(await execution.recover(lease), 'pending')
    },
  )

  await t.test(
    'a new request settles overdue work without a worker and old receipts still replay it',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const original = input(versionId)
      const { analysis } = await summaries.request(
        tenantId,
        owner,
        contract.id,
        original,
      )
      await db.$executeRaw`UPDATE ai_analyses SET created_at = clock_timestamp() - interval '2 hours' WHERE id = ${analysis.id}::uuid`
      const replacement = await summaries.request(
        tenantId,
        owner,
        contract.id,
        input(versionId, 'regenerate'),
      )
      assert.notEqual(replacement.analysis.id, analysis.id)
      const replay = await summaries.request(
        tenantId,
        owner,
        contract.id,
        original,
      )
      assert.equal(replay.analysis.id, analysis.id)
      assert.equal(replay.analysis.errorCode, 'deadline_exceeded')
    },
  )

  await t.test(
    'concurrent generation stores a receipt for every requester and replay stays bound to the original run',
    async () => {
      const { tenantId, owner, editor, contract, versionId } = await fixture()
      const intents = [input(versionId), input(versionId), input(versionId)]
      const actors = [editor, owner, editor]
      const responses = await Promise.all(
        intents.map((request, index) =>
          summaries.request(tenantId, actors[index], contract.id, request),
        ),
      )
      const analysisId = responses[0].analysis.id
      assert.equal(
        new Set(responses.map(({ analysis }) => analysis.id)).size,
        1,
      )
      assert.equal(
        await db.aiAnalysisRequest.count({ where: { tenantId, analysisId } }),
        3,
      )
      const [first, second] = await Promise.all([
        execution.claim({ tenantId, analysisId }),
        execution.claim({ tenantId, analysisId }),
      ])
      assert.notEqual(Boolean(first), Boolean(second))
      const lease = first ?? second
      assert(lease)
      assert.equal(lease.attempt, 1)
      assert.equal(
        await execution.complete(lease, result(versionId), provenance),
        true,
      )

      const cachedIntent = input(versionId)
      assert.equal(
        (await summaries.request(tenantId, owner, contract.id, cachedIntent))
          .analysis.id,
        analysisId,
      )
      const regeneration = await summaries.request(
        tenantId,
        owner,
        contract.id,
        input(versionId, 'regenerate'),
      )
      assert.notEqual(regeneration.analysis.id, analysisId)
      for (const [index, intent] of intents.entries()) {
        const replay = await summaries.request(
          tenantId,
          actors[index],
          contract.id,
          intent,
        )
        assert.equal(replay.analysis.id, analysisId)
        assert.equal(replay.analysis.status, 'completed')
      }
      assert.equal(
        (await summaries.request(tenantId, owner, contract.id, cachedIntent))
          .analysis.id,
        analysisId,
      )
      await assert.rejects(
        summaries.request(tenantId, owner, contract.id, {
          ...cachedIntent,
          action: 'regenerate',
        }),
        { status: 409, code: 'ai_request_conflict' },
      )
    },
  )

  await t.test(
    'request key races across contracts roll back the losing run',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const other = await createAgreement(tenantId, owner)
      const otherVersion = (await summaries.get(tenantId, owner, other.id))
        .document?.id
      assert(otherVersion)
      const intent = input(versionId)
      const race = await Promise.allSettled([
        summaries.request(tenantId, owner, contract.id, intent),
        summaries.request(tenantId, owner, other.id, {
          ...intent,
          documentVersionId: otherVersion,
        }),
      ])
      assert.equal(
        race.filter((response) => response.status === 'fulfilled').length,
        1,
      )
      const loser = race.find((response) => response.status === 'rejected')
      assert.equal(loser?.reason.code, 'ai_request_conflict')
      assert.equal(await db.aiAnalysis.count({ where: { tenantId } }), 1)
      assert.equal(await db.aiAnalysisRequest.count({ where: { tenantId } }), 1)
    },
  )

  await t.test(
    'PostgreSQL enforces tenant FKs, one active run and lifecycle consistency',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const otherOrg = await organization()
      const analysis = (
        await summaries.request(tenantId, owner, contract.id, input(versionId))
      ).analysis
      const row = {
        tenantId,
        requestedById: owner,
        contractDocumentId: versionId,
        kind: 'summary' as const,
      }
      await assert.rejects(db.aiAnalysis.create({ data: row }), {
        code: 'P2002',
      })
      await assert.rejects(
        db.aiAnalysis.create({ data: { ...row, tenantId: otherOrg } }),
        { code: 'P2003' },
      )
      await assert.rejects(
        db.aiAnalysisRequest.create({
          data: {
            tenantId: otherOrg,
            analysisId: analysis.id,
            requestId: randomUUID(),
            requestedById: owner,
            requestDigest: 'a'.repeat(64),
          },
        }),
        { code: 'P2003' },
      )
      await assert.rejects(
        db.$executeRaw`UPDATE ai_analyses SET status = 'processing' WHERE id = ${analysis.id}::uuid`,
        /ai_analyses_lease_check/,
      )
      await assert.rejects(
        db.$executeRaw`UPDATE ai_analyses SET result = 'null'::jsonb WHERE id = ${analysis.id}::uuid`,
        /ai_analyses_result_check/,
      )
    },
  )

  await t.test(
    'completed results survive regeneration, manual retry and later agreement versions',
    async () => {
      const { tenantId, owner, editor, viewer, contract, versionId } =
        await fixture()
      const intent = input(versionId)
      const original = (
        await summaries.request(tenantId, editor, contract.id, intent)
      ).analysis
      const lease = await execution.claim({ tenantId, analysisId: original.id })
      assert(lease)
      await assert.rejects(
        execution.complete(lease, result(randomUUID()), provenance),
        /citation does not match/,
      )
      await assert.rejects(
        execution.complete(
          lease,
          result(versionId, text.replace('30', '90')),
          provenance,
        ),
        /citation does not match/,
      )
      assert.equal(
        await execution.complete(lease, result(versionId), provenance),
        true,
      )
      const regeneration = (
        await summaries.request(
          tenantId,
          owner,
          contract.id,
          input(versionId, 'regenerate'),
        )
      ).analysis
      const active = await summaries.get(tenantId, viewer, contract.id)
      assert.equal(active.latest?.id, regeneration.id)
      assert.equal(active.summary?.id, original.id)
      assert.deepEqual(active.summary?.provenance, provenance)
      const failedLease = await execution.claim({
        tenantId,
        analysisId: regeneration.id,
      })
      assert(failedLease)
      assert.equal(await execution.fail(failedLease, 'invalid_output'), true)
      assert.equal(
        (await summaries.get(tenantId, viewer, contract.id)).summary?.id,
        original.id,
      )
      const retry = {
        action: 'retry' as const,
        requestId: randomUUID(),
        documentVersionId: versionId,
        failedAnalysisId: regeneration.id,
      }
      const retried = (
        await summaries.request(tenantId, owner, contract.id, retry)
      ).analysis
      assert.notEqual(retried.id, regeneration.id)
      assert.equal(
        (await summaries.request(tenantId, owner, contract.id, retry)).analysis
          .id,
        retried.id,
      )
      await assert.rejects(
        summaries.request(tenantId, owner, contract.id, {
          ...retry,
          failedAnalysisId: original.id,
        }),
        { status: 409, code: 'ai_request_conflict' },
      )
      const retriedLease = await execution.claim({
        tenantId,
        analysisId: retried.id,
      })
      assert(retriedLease)
      assert.equal(retriedLease.attempt, 1)

      const renamed = await contracts.update(tenantId, owner, contract.id, {
        version: contract.version,
        title: 'Renamed',
      })
      assert.equal(
        (await summaries.get(tenantId, viewer, contract.id)).summary?.id,
        original.id,
      )
      await contracts.update(tenantId, owner, contract.id, {
        version: renamed.version,
        document: document('Amended terms.'),
      })
      assert.equal(
        await execution.complete(retriedLease, result(versionId), provenance),
        false,
      )
      assert.equal(
        await db.aiAnalysis
          .findUnique({ where: { id: retried.id } })
          .then((row) => row?.errorCode),
        'source_changed',
      )
      assert.equal(
        (await summaries.get(tenantId, viewer, contract.id)).summary,
        null,
      )
      const historical = await summaries.get(tenantId, viewer, contract.id, {
        documentVersionId: versionId,
      })
      assert.equal(historical.document?.current, false)
      assert.equal(historical.summary?.id, original.id)
      assert.equal(
        (await summaries.request(tenantId, editor, contract.id, intent))
          .analysis.id,
        original.id,
      )
      await assert.rejects(
        summaries.request(tenantId, owner, contract.id, input(versionId)),
        { status: 409, code: 'ai_document_conflict' },
      )
    },
  )

  await t.test(
    'lease expiry fences old executors and persists retry limits across recovery',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const analysis = (
        await summaries.request(tenantId, owner, contract.id, input(versionId))
      ).analysis
      const target = { tenantId, analysisId: analysis.id }
      const first = await execution.claim(target)
      assert(first)
      assert.equal(
        first.attemptDeadlineAt.getTime() - first.leaseExpiresAt.getTime(),
        600_000,
      )
      assert(first.leaseExpiresAt <= first.attemptDeadlineAt)
      assert.equal(
        await execution.renew({ ...first, executionToken: randomUUID() }),
        null,
      )
      assert(await execution.renew(first))
      await db.$executeRaw`UPDATE ai_analyses
      SET lease_expires_at = clock_timestamp() - INTERVAL '1 second'
      WHERE id = ${analysis.id}::uuid`
      assert.equal(
        await execution.complete(first, result(versionId), provenance),
        false,
      )
      assert.equal(await execution.recover(target), 'pending')
      assert.equal(await execution.claim(target), null)
      await requeueNow(analysis.id)
      const second = await execution.claim(target)
      assert(second)
      assert.equal(second.attempt, 2)
      assert.notEqual(second.executionToken, first.executionToken)
      assert.deepEqual(second.runDeadlineAt, first.runDeadlineAt)
      assert.equal(await execution.fail(first, 'provider_timeout'), false)
      assert.equal(
        await execution.complete(first, result(versionId), provenance),
        false,
      )
      assert.equal(await execution.fail(second, 'provider_timeout'), true)
      assert.equal(await execution.claim(target), null)
      assert.equal(await execution.recover(target), null)
      const view = await summaries.get(tenantId, owner, contract.id)
      assert.equal(view.latest?.status, 'failed')
      assert.equal(view.latest?.errorCode, 'provider_timeout')
    },
  )

  await t.test(
    'a retry preserves the first claim deadline even when the run is pending',
    async () => {
      const { tenantId, owner, contract, versionId } = await fixture()
      const { analysis } = await summaries.request(
        tenantId,
        owner,
        contract.id,
        input(versionId),
      )
      const target = { tenantId, analysisId: analysis.id }
      const lease = await execution.claim(target)
      assert(lease)
      assert.equal(await execution.fail(lease, 'provider_unavailable'), true)
      assert.equal(
        (await summaries.get(tenantId, owner, contract.id)).latest?.status,
        'pending',
      )
      await db.$executeRaw`UPDATE ai_analyses SET
      created_at = clock_timestamp() - INTERVAL '10 seconds',
      started_at = clock_timestamp() - INTERVAL '5 seconds',
      run_deadline_at = clock_timestamp() - INTERVAL '1 second'
      WHERE id = ${analysis.id}::uuid`
      assert.equal(await execution.recover(target), 'failed')
      assert.equal(
        (await summaries.get(tenantId, owner, contract.id)).latest?.errorCode,
        'deadline_exceeded',
      )
      assert.equal(await execution.claim(target), null)
    },
  )

  await t.test(
    'authorization is checked on reads, receipts, claims and publication',
    async () => {
      const { tenantId, owner, editor, viewer, contract, versionId } =
        await fixture()
      const otherTenantId = await organization()
      await db.membership.create({
        data: { tenantId: otherTenantId, userId: owner, role: 'owner' },
      })
      const other = await createAgreement(otherTenantId, owner)
      const intent = input(versionId)
      const { analysis } = await summaries.request(
        tenantId,
        editor,
        contract.id,
        intent,
      )
      assert.equal(
        (await summaries.get(tenantId, viewer, contract.id)).latest?.id,
        analysis.id,
      )
      await assert.rejects(
        summaries.request(tenantId, viewer, contract.id, intent),
        { status: 403 },
      )
      await assert.rejects(summaries.get(otherTenantId, owner, contract.id), {
        status: 404,
      })
      await assert.rejects(
        summaries.get(otherTenantId, owner, other.id, {
          documentVersionId: versionId,
        }),
        { status: 404 },
      )
      await assert.rejects(summaries.get(otherTenantId, editor, other.id), {
        status: 404,
      })
      assert.equal(
        await execution.claim({
          tenantId: otherTenantId,
          analysisId: analysis.id,
        }),
        null,
      )

      const lease = await execution.claim({ tenantId, analysisId: analysis.id })
      assert(lease)
      await withOrganizationOwner(db, tenantId, owner, (tx) =>
        tx.membership.update({
          where: { tenantId_userId: { tenantId, userId: editor } },
          data: { role: 'viewer' },
        }),
      )
      await assert.rejects(
        summaries.request(tenantId, editor, contract.id, intent),
        { status: 403 },
      )
      assert.equal(await execution.renew(lease), null)
      assert.equal(
        await execution.complete(lease, result(versionId), provenance),
        false,
      )
      assert.equal(
        (await summaries.get(tenantId, viewer, contract.id)).latest?.errorCode,
        'access_revoked',
      )

      const pending = (
        await summaries.request(tenantId, owner, contract.id, input(versionId))
      ).analysis
      await contracts.remove(tenantId, owner, contract.id, contract.version)
      assert.equal(
        await execution.claim({ tenantId, analysisId: pending.id }),
        null,
      )
      assert.equal(
        (await db.aiAnalysis.findUnique({ where: { id: pending.id } }))?.status,
        'cancelled',
      )
      await assert.rejects(summaries.get(tenantId, viewer, contract.id), {
        status: 404,
      })
    },
  )

  await t.test(
    'publication waits for an in-flight membership revocation',
    async () => {
      const { tenantId, owner, editor, contract, versionId } = await fixture()
      const { analysis } = await summaries.request(
        tenantId,
        editor,
        contract.id,
        input(versionId),
      )
      const lease = await execution.claim({ tenantId, analysisId: analysis.id })
      assert(lease)

      let publication: Promise<boolean> | undefined
      await withOrganizationOwner(db, tenantId, owner, async (tx) => {
        const [{ pid }] = await tx.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`
        await tx.membership.delete({
          where: { tenantId_userId: { tenantId, userId: editor } },
        })
        publication = execution.complete(lease, result(versionId), provenance)
        await waitForBlockedTransaction(db, pid)
      })
      assert(publication)
      assert.equal(await publication, false)
      const view = await summaries.get(tenantId, owner, contract.id)
      assert.equal(view.latest?.errorCode, 'access_revoked')
      assert.equal(view.summary, null)
    },
  )
})
