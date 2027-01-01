const failures = {
  cancelled: ['AI request was cancelled', false],
  configuration: ['AI provider configuration is unavailable', false],
  context_limit: ['AI input exceeds the context budget', false],
  invalid_output: ['AI provider returned an invalid structured result', false],
  output_limit: ['AI generation reached its output limit', false],
  overloaded: ['AI provider is busy', true],
  rejected: ['AI provider rejected the request', false],
  timeout: ['AI request timed out', true],
  unavailable: ['AI provider is unavailable', true],
} as const

export class AIError extends Error {
  readonly retryable: boolean

  constructor(readonly code: keyof typeof failures) {
    const [message, retryable] = failures[code]
    super(message)
    this.name = 'AIError'
    this.retryable = retryable
  }
}
