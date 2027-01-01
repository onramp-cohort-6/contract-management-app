import { z } from 'zod'
import { inputTokenBudget } from './context.js'
import { AIError } from './errors.js'

type Prompt = {
  system: string
  input: string
  maxOutputTokens: number
  signal?: AbortSignal
}

export type ProviderRequest = Prompt & { format: z.core.JSONSchema.JSONSchema }

export type ProviderResult = {
  content: string
  model: string
  modelDigest?: string
  inputTokens: number
  outputTokens: number
}

export interface AIProvider {
  readonly id: string
  readonly contextTokens: number
  estimateTokens(text: string): number
  generate(request: ProviderRequest): Promise<ProviderResult>
}

export async function generateStructured<T extends z.ZodType>(
  provider: AIProvider,
  { schema, ...request }: Prompt & { schema: T },
) {
  if (request.signal?.aborted) throw new AIError('cancelled')
  const inputBudget = inputTokenBudget(
    provider.contextTokens,
    request.maxOutputTokens,
  )
  const estimatedTokens =
    provider.estimateTokens(request.system) +
    provider.estimateTokens(request.input)
  if (estimatedTokens > inputBudget) throw new AIError('context_limit')

  const { content, ...metadata } = await provider.generate({
    ...request,
    format: z.toJSONSchema(schema, { target: 'draft-7' }),
  })
  if (request.signal?.aborted) throw new AIError('cancelled')
  if (metadata.inputTokens + request.maxOutputTokens > provider.contextTokens) {
    throw new AIError('context_limit')
  }
  if (metadata.outputTokens > request.maxOutputTokens) {
    throw new AIError('output_limit')
  }

  let value: unknown
  try {
    value = JSON.parse(content)
  } catch {
    throw new AIError('invalid_output')
  }
  let output: z.output<T>
  try {
    output = schema.parse(value)
  } catch {
    throw new AIError('invalid_output')
  }
  return { output, provider: provider.id, ...metadata }
}
