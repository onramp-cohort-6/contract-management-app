import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { Express } from 'express'

export async function startHttpServer(app: Express) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  return {
    base: 'http://127.0.0.1:' + address.port,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    },
  }
}
