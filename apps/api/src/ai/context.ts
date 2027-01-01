import { AIError } from './errors.js'

// Reserve space for model-specific chat framing and other tokens the caller
// does not supply. The output reservation must also fit in the same window.
const contextReserve = 512

export function inputTokenBudget(
  contextTokens: number,
  maxOutputTokens: number,
) {
  const available = contextTokens - maxOutputTokens - contextReserve
  if (
    !Number.isSafeInteger(contextTokens) ||
    !Number.isSafeInteger(maxOutputTokens) ||
    maxOutputTokens < 1 ||
    available < 1
  ) {
    throw new AIError('context_limit')
  }
  return available
}

// Byte-level BPE for the evaluated Qwen model. Count one token per UTF-8 byte
// as a conservative estimate without adding a tokenizer dependency.
export function estimateUtf8Tokens(text: string) {
  return Buffer.byteLength(text, 'utf8')
}
