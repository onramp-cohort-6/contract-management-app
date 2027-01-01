import { z } from 'zod'
import type { OllamaConfig } from './config.js'
import { estimateUtf8Tokens } from './context.js'
import { AIError } from './errors.js'
import type { AIProvider } from './provider.js'

const maxResponseBytes = 256 * 1024
const usage = z.int().nonnegative()
const chatResponse = z.object({
  model: z.string().min(1).max(150),
  done: z.literal(true),
  done_reason: z.string(),
  message: z.object({ role: z.literal('assistant'), content: z.string() }),
  prompt_eval_count: usage,
  eval_count: usage,
})
const tagsResponse = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      digest: z
        .string()
        .regex(/^[a-f0-9]{64}$/i)
        .optional()
        .catch(undefined),
    }),
  ),
})
const errorResponse = z.object({ error: z.string() })

async function readJson(response: Response): Promise<unknown> {
  if (!response.body) throw new AIError('invalid_output')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxResponseBytes) throw new AIError('invalid_output')
      chunks.push(value)
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(
        Buffer.concat(chunks, bytes),
      ),
    )
  } catch {
    throw new AIError('invalid_output')
  }
}

async function checkStatus(response: Response) {
  if (response.ok) return
  const { status } = response
  if (status === 400 || status === 422 || status === 500) {
    const body = errorResponse.safeParse(
      await readJson(response).catch(() => undefined),
    )
    if (
      body.success &&
      /context (?:length|window|size)|(?:prompt|input) (?:is )?too long/i.test(
        body.data.error,
      )
    ) {
      throw new AIError('context_limit')
    }
  } else {
    void response.body?.cancel().catch(() => undefined)
  }
  if (status === 408 || status === 504) throw new AIError('timeout')
  if (status === 429 || status === 503) throw new AIError('overloaded')
  if (status === 401 || status === 403 || status === 404)
    throw new AIError('configuration')
  if (status >= 500) throw new AIError('unavailable')
  throw new AIError('rejected')
}

export function createOllamaProvider(
  config: OllamaConfig,
  send: typeof fetch = fetch,
): AIProvider {
  // Always use the explicit tag when resolving model provenance.
  const model = config.model.includes(':')
    ? config.model
    : `${config.model}:latest`
  const chatUrl = new URL('/api/chat', config.baseUrl)
  const tagsUrl = new URL('/api/tags', config.baseUrl)

  async function modelDigest(signal: AbortSignal) {
    try {
      const response = await send(tagsUrl, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(3_000)]),
        redirect: 'error',
      })
      await checkStatus(response)
      const tags = tagsResponse.parse(await readJson(response))
      return tags.models.find(({ name }) => name === model)?.digest
    } catch {
      // Digest lookup is best effort. A moved tag is not an immutable pin.
      return undefined
    }
  }

  return {
    id: 'ollama',
    contextTokens: config.contextTokens,
    estimateTokens: estimateUtf8Tokens,
    async generate(request) {
      const timeout = AbortSignal.timeout(config.requestTimeoutMs)
      const signal = request.signal
        ? AbortSignal.any([request.signal, timeout])
        : timeout
      try {
        signal.throwIfAborted()
        const digest = await modelDigest(signal)
        signal.throwIfAborted()
        const response = await send(chatUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify({
            model,
            stream: false,
            think: false,
            truncate: false,
            shift: false,
            format: request.format,
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.input },
            ],
            options: {
              num_ctx: config.contextTokens,
              num_predict: request.maxOutputTokens,
              temperature: 0,
            },
          }),
        })
        await checkStatus(response)
        const parsed = chatResponse.safeParse(await readJson(response))
        signal.throwIfAborted()
        if (!parsed.success) throw new AIError('invalid_output')
        const data = parsed.data
        if (data.done_reason === 'length') throw new AIError('output_limit')
        if (data.done_reason !== 'stop' || data.model !== model) {
          throw new AIError('invalid_output')
        }
        return {
          content: data.message.content,
          model: data.model,
          modelDigest: digest,
          inputTokens: data.prompt_eval_count,
          outputTokens: data.eval_count,
        }
      } catch (error) {
        if (request.signal?.aborted) throw new AIError('cancelled')
        if (timeout.aborted) throw new AIError('timeout')
        if (error instanceof AIError) throw error
        // Transport errors can include URLs and raw provider errors can quote
        // the input. Discard them before returning the classified failure.
        throw new AIError('unavailable')
      }
    },
  }
}
