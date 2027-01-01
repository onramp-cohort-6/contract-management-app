import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { readAIConfig } from '../src/ai/config.js'
import { estimateUtf8Tokens, inputTokenBudget } from '../src/ai/context.js'
import { AIError } from '../src/ai/errors.js'
import { createOllamaProvider } from '../src/ai/ollama.js'
import { generateStructured } from '../src/ai/provider.js'
import { prepareAgreementSource, verifyQuotation } from '../src/ai/source.js'

const config = readAIConfig({ AI_ENABLED: 'true' })!
const digest = 'a'.repeat(64)
const request = {
  system: 'Copy the payment clause.',
  input: 'Payment is due in 30 days unless disputed.',
  maxOutputTokens: 128,
  schema: z.strictObject({ quote: z.string().min(1).max(200) }),
}
const chat = {
  model: config.model,
  done: true,
  done_reason: 'stop',
  message: {
    role: 'assistant',
    content: JSON.stringify({ quote: request.input }),
  },
  prompt_eval_count: 40,
  eval_count: 12,
}

function mockProvider(response: () => Response) {
  return createOllamaProvider(config, async (url) => {
    if (String(url).endsWith('/api/tags')) return Response.json({ models: [] })
    return response()
  })
}

function aiFailure(code: AIError['code'], retryable = false) {
  return (error: unknown) =>
    error instanceof AIError &&
    error.code === code &&
    error.retryable === retryable
}

test('AI is opt-in and validates safe configuration with 8K and 16K context', () => {
  assert.equal(readAIConfig({ AI_MODEL: 'ignored when disabled' }), undefined)
  assert.equal(config.contextTokens, 8192)
  assert.equal(config.requestTimeoutMs, 240_000)
  assert.equal(config.model, 'qwen3.5:4b-q4_K_M')
  assert.equal(
    readAIConfig({ AI_ENABLED: 'true', AI_CONTEXT_TOKENS: '16384' })
      ?.contextTokens,
    16384,
  )
  const invalid = [
    ['AI_ENABLED', 'yes'],
    ['AI_CONTEXT_TOKENS', '4096'],
    ['AI_REQUEST_TIMEOUT_MS', '301000'],
    ['AI_PROVIDER', 'unconfigured'],
    ['OLLAMA_BASE_URL', 'https://hidden:secret@example.test'],
    ['OLLAMA_BASE_URL', 'http://example.test'],
  ]
  for (const [name, value] of invalid) {
    assert.throws(() => readAIConfig({ AI_ENABLED: 'true', [name]: value }), {
      message: `Invalid AI configuration: ${name}`,
    })
  }
})

test('Ollama sends constrained chat and returns validated output with model provenance', async () => {
  const calls: string[] = []
  const provider = createOllamaProvider(config, async (url, options) => {
    const path = new URL(String(url)).pathname
    calls.push(path)
    assert.equal(options?.redirect, 'error')
    if (path === '/api/tags') {
      return Response.json({
        models: [
          { name: 'qwen3.5:4b', digest: 'b'.repeat(64) },
          { name: config.model, digest },
        ],
      })
    }
    const body = JSON.parse(String(options?.body))
    assert.equal(body.model, config.model)
    assert.equal(body.stream, false)
    assert.equal(body.think, false)
    assert.equal(body.truncate, false)
    assert.equal(body.shift, false)
    assert.deepEqual(body.options, {
      num_ctx: 8192,
      num_predict: 128,
      temperature: 0,
    })
    assert.deepEqual(
      body.format,
      z.toJSONSchema(request.schema, { target: 'draft-7' }),
    )
    assert.deepEqual(body.messages, [
      { role: 'system', content: request.system },
      { role: 'user', content: request.input },
    ])
    return Response.json(chat)
  })

  assert.deepEqual(await generateStructured(provider, request), {
    output: { quote: request.input },
    provider: 'ollama',
    model: config.model,
    modelDigest: digest,
    inputTokens: 40,
    outputTokens: 12,
  })
  assert.deepEqual(calls, ['/api/tags', '/api/chat'])
})

test('structured generation rejects malformed, truncated and out-of-budget responses', async () => {
  const outputs: [Response, AIError['code']][] = [
    [new Response('broken JSON'), 'invalid_output'],
    [new Response('x'.repeat(256 * 1024 + 1)), 'invalid_output'],
    [
      Response.json({ ...chat, message: { ...chat.message, content: '{' } }),
      'invalid_output',
    ],
    [
      Response.json({
        ...chat,
        message: { ...chat.message, content: '{"quote":""}' },
      }),
      'invalid_output',
    ],
    [Response.json({ ...chat, model: 'other' }), 'invalid_output'],
    [Response.json({ ...chat, done: false }), 'invalid_output'],
    [Response.json({ ...chat, done_reason: 'length' }), 'output_limit'],
    [Response.json({ ...chat, eval_count: 129 }), 'output_limit'],
    [
      Response.json({ ...chat, prompt_eval_count: 8192 - 127 }),
      'context_limit',
    ],
  ]
  for (const [response, code] of outputs) {
    await assert.rejects(
      generateStructured(
        mockProvider(() => response),
        request,
      ),
      aiFailure(code),
    )
  }
})

test('provider errors are classified without including raw response text', async () => {
  const failures = [
    [404, 'configuration', false],
    [400, 'rejected', false],
    [429, 'overloaded', true],
    [503, 'overloaded', true],
    [502, 'unavailable', true],
    [504, 'timeout', true],
  ] as const
  for (const [status, code, retryable] of failures) {
    const provider = mockProvider(() =>
      Response.json({ error: 'private provider details' }, { status }),
    )
    await assert.rejects(
      generateStructured(provider, request),
      (error) =>
        aiFailure(code, retryable)(error) && !String(error).includes('private'),
    )
  }
  const overflow = mockProvider(() =>
    Response.json({ error: 'input exceeds context length' }, { status: 400 }),
  )
  await assert.rejects(
    generateStructured(overflow, request),
    aiFailure('context_limit'),
  )
  const failed = createOllamaProvider(config, async () => {
    throw new TypeError('private transport details')
  })
  await assert.rejects(
    generateStructured(failed, request),
    aiFailure('unavailable', true),
  )
})

test('missing digest metadata does not prevent valid generation', async () => {
  const provider = createOllamaProvider(config, async (url) =>
    String(url).endsWith('/api/tags')
      ? new Response('', { status: 404 })
      : Response.json(chat),
  )
  assert.equal(
    (await generateStructured(provider, request)).modelDigest,
    undefined,
  )
})

test('generation classifies timeout and cancellation separately', async () => {
  const provider = createOllamaProvider(
    { ...config, requestTimeoutMs: 25 },
    async (url, options) => {
      if (String(url).endsWith('/api/tags'))
        return Response.json({ models: [] })
      await delay(100, undefined, { signal: options?.signal ?? undefined })
      return Response.json(chat)
    },
  )
  await assert.rejects(
    generateStructured(provider, request),
    aiFailure('timeout', true),
  )
  const cancellation = new AbortController()
  const pending = generateStructured(provider, {
    ...request,
    signal: cancellation.signal,
  })
  cancellation.abort()
  await assert.rejects(pending, aiFailure('cancelled'))
})

test('context preflight reserves framing and output, counting UTF-8 input before dispatch', async () => {
  assert.equal(inputTokenBudget(8192, 1536), 6144)
  assert.equal(inputTokenBudget(16384, 1536), 14336)
  assert.throws(() => inputTokenBudget(8192, 0), aiFailure('context_limit'))
  assert.throws(() => inputTokenBudget(8192, 8192), aiFailure('context_limit'))
  assert.equal(estimateUtf8Tokens('a款🙂'), 8)
  const input = '款'.repeat(2800)
  const provider = createOllamaProvider(config, async () => {
    assert.fail('Oversized input reached Ollama')
  })
  await assert.rejects(
    generateStructured(provider, { ...request, input }),
    aiFailure('context_limit'),
  )
  const provider16k = mockProvider(() => Response.json(chat))
  await generateStructured(
    { ...provider16k, contextTokens: 16384 },
    { ...request, input },
  )
})

test('source segmentation preserves every character, prefers breaks and splits long Unicode text safely', () => {
  const text = 'Intro\n\nPayment terms\n🙂🙂🙂🙂款項例外\n\nLast clause.'
  const source = prepareAgreementSource('version-a', text, 16)
  assert.equal(source.segments[0].text, 'Intro\n\n')
  assert.equal(source.segments.map((segment) => segment.text).join(''), text)
  let start = 0
  for (const segment of source.segments) {
    assert.equal(segment.startOffset, start)
    assert.equal(text.slice(start, segment.endOffset), segment.text)
    assert.ok(Buffer.byteLength(segment.text) <= 16)
    assert.doesNotMatch(segment.text, /[\uD800-\uDFFF]/u)
    start = segment.endOffset
  }
  assert.deepEqual(prepareAgreementSource('version-a', '', 4).segments, [])
  assert.throws(() => prepareAgreementSource('version-a', text, 3), RangeError)
})

test('quotation checks exact spans, rejects ambiguous copies and preserves dates, currencies and exceptions', () => {
  const quote = 'EUR 5,000 due 02/03/2027, unless disputed.'
  const text = `🙂 Terms\n\n${quote} USD 5,000 appears in Annex B.\nRepeat Repeat`
  const source = prepareAgreementSource('version-a', text)
  const evidence = { segmentId: 's-1', quote }
  assert.deepEqual(verifyQuotation(source, evidence), {
    ...evidence,
    documentVersionId: 'version-a',
    startOffset: text.indexOf(quote),
    endOffset: text.indexOf(quote) + quote.length,
  })
  for (const invalid of [
    'Repeat',
    ' ',
    '\uD83D',
    quote.replace('EUR', 'USD'),
    quote.replace('02/03/2027', 'March 2, 2027'),
    quote.replace(', unless disputed', ''),
  ]) {
    assert.equal(
      verifyQuotation(source, { ...evidence, quote: invalid }),
      undefined,
    )
  }
  // Existence of an exact subphrase is not a decision to omit its exception.
  assert.ok(
    verifyQuotation(source, { ...evidence, quote: 'EUR 5,000 due 02/03/2027' }),
  )
  assert.equal(
    verifyQuotation(source, { ...evidence, segmentId: 's-2' }),
    undefined,
  )
  assert.equal(
    verifyQuotation(
      prepareAgreementSource('version-b', 'An amended clause.'),
      evidence,
    ),
    undefined,
  )
  assert.equal(
    verifyQuotation(prepareAgreementSource('version-a', 'aaaa'), {
      segmentId: 's-1',
      quote: 'aaa',
    }),
    undefined,
  )
})
