import type { Server } from 'node:http'

export function installShutdown(
  server: Pick<Server, 'close' | 'closeAllConnections'>,
  disconnectRedis: () => void,
  disconnectDatabase: () => Promise<void>,
  deadlineMs = 10_000,
) {
  let closing = false

  async function shutdown() {
    if (closing) return
    closing = true
    const deadline = setTimeout(() => {
      process.stderr.write('API shutdown exceeded its deadline\n')
      process.exit(1)
    }, deadlineMs)

    try {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
      disconnectRedis()
      await disconnectDatabase()
    } catch {
      process.stderr.write('Could not shut down the API cleanly\n')
      process.exitCode = 1
    } finally {
      clearTimeout(deadline)
    }
  }

  // Keep listeners installed so repeated signals cannot bypass cleanup.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, shutdown)
  }
  return shutdown
}
