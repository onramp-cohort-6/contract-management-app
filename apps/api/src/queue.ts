// Local infrastructure probe only. Domain queues must carry tenant context.
export const SMOKE_QUEUE = 'pactly-infrastructure-smoke'
export const SMOKE_JOB = 'ping'

export type SmokeResult = { status: 'ok' }
