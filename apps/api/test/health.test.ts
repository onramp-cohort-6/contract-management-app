import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../src/app.js'
import { readEnv, readQueueEnv } from '../src/config/env.js'
import { redisConnection } from '../src/config/redis.js'

async function withApi(
  ready: () => Promise<boolean>,
  run: (url: string) => Promise<void>,
) {
  const server = createApp(ready).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('health and readiness are successful with healthy dependencies', async () => {
  await withApi(
    async () => true,
    async (url) => {
      const health = await fetch(`${url}/health`)
      assert.equal(health.status, 200)
      assert.deepEqual(await health.json(), { status: 'ok' })
      const ready = await fetch(`${url}/ready`)
      assert.equal(ready.status, 200)
      assert.equal(ready.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await ready.json(), { status: 'ready' })
    },
  )
})

test('a synchronous readiness error returns a generic 503', async () => {
  await withApi(
    () => {
      throw new Error('secret')
    },
    async (url) => {
      const response = await fetch(`${url}/ready`)
      assert.equal(response.status, 503)
      assert.deepEqual(await response.json(), { status: 'unavailable' })
    },
  )
})

test('queue processes only require Redis and accept encoded credentials and TLS', () => {
  const env = readQueueEnv({
    REDIS_URL: 'rediss://demo:pass%40word@[::1]:6380/2',
  })
  assert.deepEqual(redisConnection(env.REDIS_URL), {
    host: '::1',
    port: 6380,
    db: 2,
    username: 'demo',
    password: 'pass@word',
    tls: {},
    connectTimeout: 3000,
  })
})

test('invalid Redis settings fail at startup without exposing the connection URL', () => {
  for (const url of [
    'redis://:secret@localhost/-1',
    'redis://:%secret@localhost',
    'redis:///0',
    'redis://localhost/1e1',
  ]) {
    assert.throws(() => readQueueEnv({ REDIS_URL: url }), {
      message: 'Invalid configuration: REDIS_URL',
    })
  }
})

test('readiness fails closed without leaking internal errors', async () => {
  await withApi(
    async () => {
      throw new Error('secret')
    },
    async (url) => {
      const response = await fetch(`${url}/ready`)
      assert.equal(response.status, 503)
      assert.deepEqual(await response.json(), { status: 'unavailable' })
      assert.equal((await fetch(`${url}/contracts`)).status, 404)
    },
  )
})

test('configuration rejects invalid connection strings without exposing them', () => {
  assert.throws(
    () =>
      readEnv({ DATABASE_URL: 'secret', REDIS_URL: 'redis://localhost:6380' }),
    (error: Error) =>
      error.message.includes('DATABASE_URL') &&
      !error.message.includes('secret'),
  )
})
