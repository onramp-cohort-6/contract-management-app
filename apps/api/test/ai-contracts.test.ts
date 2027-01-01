import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import {
  aiAnalysisStateSchema,
  aiCitationSchema,
  aiSummaryResponseSchema,
  aiSummaryResultSchema,
  requestAISummarySchema,
} from '@pactly/contracts'

const citation = {
  documentVersionId: randomUUID(),
  segmentId: 's-1',
  quote: 'EUR 100 unless disputed.',
  startOffset: 7,
  endOffset: 7 + 'EUR 100 unless disputed.'.length,
}
const claim = { text: citation.quote, citations: [citation] }
const section = { key: 'payment', status: 'supported', claims: [claim] }
const result = { schemaVersion: 1, sections: [section] }
const createdAt = '2027-01-01T00:00:00.000Z'

test('AI request contracts reject client-selected provider, content and invalid retry targets', () => {
  const request = {
    requestId: randomUUID().toUpperCase(),
    documentVersionId: citation.documentVersionId,
    action: 'generate',
  }
  assert.equal(
    requestAISummarySchema.parse(request).requestId,
    request.requestId.toLowerCase(),
  )
  assert.equal(
    requestAISummarySchema.safeParse({
      ...request,
      model: 'untrusted',
      content: 'draft',
    }).success,
    false,
  )
  assert.equal(
    requestAISummarySchema.safeParse({ ...request, action: 'retry' }).success,
    false,
  )
})

test('citations and summary sections require exact range lengths and bounded evidence', () => {
  assert.equal(
    aiCitationSchema.safeParse({
      ...citation,
      endOffset: citation.endOffset + 1,
    }).success,
    false,
  )
  assert.equal(
    aiCitationSchema.safeParse({ ...citation, startOffset: -1 }).success,
    false,
  )
  assert.equal(aiSummaryResultSchema.safeParse(result).success, true)
  assert.equal(
    aiSummaryResultSchema.safeParse({
      ...result,
      sections: [{ key: 'payment', status: 'not_found', claims: [] }],
    }).success,
    false,
  )
  assert.equal(
    aiSummaryResultSchema.safeParse({
      ...result,
      sections: [
        { ...section, claims: [{ ...claim, citations: [citation, citation] }] },
      ],
    }).success,
    false,
  )
  assert.equal(
    aiSummaryResultSchema.safeParse({ ...result, sections: [section, section] })
      .success,
    false,
  )
  assert.equal(
    aiSummaryResultSchema.safeParse({
      ...result,
      sections: [{ ...section, status: 'conflicting' }],
    }).success,
    false,
  )
  assert.equal(
    aiSummaryResultSchema.safeParse({
      ...result,
      sections: [{ ...section, claims: [{ ...claim, citations: [] }] }],
    }).success,
    false,
  )
})

test('analysis DTOs hide execution state and completed summaries use the selected document', () => {
  const latest = {
    id: randomUUID(),
    documentVersionId: citation.documentVersionId,
    createdAt,
    finishedAt: null,
    errorCode: null,
    kind: 'summary',
    status: 'processing',
  }
  assert.equal(aiAnalysisStateSchema.safeParse(latest).success, true)
  assert.equal(
    aiAnalysisStateSchema.safeParse({ ...latest, executionToken: randomUUID() })
      .success,
    false,
  )
  assert.equal(
    aiAnalysisStateSchema.safeParse({
      ...latest,
      status: 'failed',
      finishedAt: createdAt,
    }).success,
    false,
  )
  const view = {
    document: {
      id: citation.documentVersionId,
      versionNumber: 1,
      current: true,
    },
    latest,
    summary: {
      ...latest,
      id: randomUUID(),
      status: 'completed',
      finishedAt: createdAt,
      result,
      provenance: {
        provider: 'ollama',
        model: 'qwen3.5:4b-q4_K_M',
        modelDigest: null,
        promptVersion: 'summary-v1',
      },
    },
  }
  assert.equal(aiSummaryResponseSchema.safeParse(view).success, true)
  assert.equal(
    aiSummaryResponseSchema.safeParse({
      ...view,
      document: { ...view.document, id: randomUUID() },
    }).success,
    false,
  )
})
