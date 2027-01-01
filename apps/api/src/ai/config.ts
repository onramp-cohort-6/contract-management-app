import { z } from 'zod'
import { isLoopback } from '../config/storage-env.js'

const enabledSchema = z.enum(['true', 'false']).default('false')
const contextSchema = z
  .enum(['8192', '16384'])
  .default('8192')
  .transform(Number)
const ollamaConfigSchema = z.object({
  AI_PROVIDER: z.literal('ollama').default('ollama'),
  AI_MODEL: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^\S+$/)
    .default('qwen3.5:4b-q4_K_M'),
  OLLAMA_BASE_URL: z
    .url({ protocol: /^https?$/ })
    .refine((value) => {
      const url = URL.parse(value)
      return Boolean(
        url &&
        (url.protocol === 'https:' || isLoopback(url.hostname)) &&
        !url.username &&
        !url.password &&
        url.pathname === '/' &&
        !url.search &&
        !url.hash,
      )
    })
    .default('http://127.0.0.1:11434'),
  AI_CONTEXT_TOKENS: contextSchema,
  AI_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(300_000)
    .default(240_000),
})

export function readAIConfig(source: NodeJS.ProcessEnv = process.env) {
  const enabled = enabledSchema.safeParse(source.AI_ENABLED)
  if (!enabled.success) throw new Error('Invalid AI configuration: AI_ENABLED')
  if (enabled.data === 'false') return undefined

  const result = ollamaConfigSchema.safeParse(source)
  if (!result.success) {
    const keys = new Set(
      result.error.issues.map((issue) => issue.path.join('.')),
    )
    throw new Error(`Invalid AI configuration: ${[...keys].join(', ')}`)
  }
  return {
    provider: result.data.AI_PROVIDER,
    model: result.data.AI_MODEL,
    baseUrl: result.data.OLLAMA_BASE_URL,
    contextTokens: result.data.AI_CONTEXT_TOKENS,
    requestTimeoutMs: result.data.AI_REQUEST_TIMEOUT_MS,
  }
}

export type OllamaConfig = Omit<
  NonNullable<ReturnType<typeof readAIConfig>>,
  'provider'
>

export function configuredAI() {
  try {
    return readAIConfig()
  } catch (error) {
    // readAIConfig reports setting names only. AI can be corrected without
    // making session, contract, or template routes unavailable.
    if (error instanceof Error) process.stderr.write(`${error.message}\n`)
    return undefined
  }
}
