import assert from 'node:assert/strict'
import { test } from 'node:test'
import { redisConnection } from '../src/config/redis.js'
import { localSmokeConnection, runSmokeJob } from '../src/queue.js'

test('smoke tools accept loopback Redis and reject remote and production targets', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    assert.ok(localSmokeConnection({ REDIS_URL: `redis://${host}:6380` }))
  }
  for (const host of [
    'redis.example.test',
    'localhost.example.test',
    '192.0.2.1',
  ]) {
    const REDIS_URL = `redis://user:secret@${host}:6380`
    assert.throws(() => localSmokeConnection({ REDIS_URL }), {
      message: 'Infrastructure smoke jobs require a loopback Redis endpoint',
    })
    assert.equal(redisConnection(REDIS_URL).host, host)
  }
  assert.throws(
    () =>
      localSmokeConnection({
        NODE_ENV: 'production',
        REDIS_URL: 'redis://127.0.0.1:6380',
      }),
    /local-only/,
  )
})

test('failed smoke invocations remove only their own job without masking the error', async () => {
  const enqueued: string[] = []
  const removed: string[] = []
  const timeout = new Error('wait timed out')
  const queue: Parameters<typeof runSmokeJob>[0] = {
    async add(_name, _data, options) {
      assert.ok(options?.jobId)
      enqueued.push(options.jobId)
      return {
        async waitUntilFinished() {
          throw timeout
        },
      }
    },
    async remove(id, options) {
      assert.deepEqual(options, { removeChildren: false })
      removed.push(id)
      throw new Error('Redis unavailable during cleanup')
    },
  }
  for (let i = 0; i < 2; i++) {
    await assert.rejects(
      runSmokeJob(queue, async () => {
        throw timeout
      }),
      (error) => error === timeout,
    )
  }
  assert.deepEqual(removed, enqueued)
  assert.equal(new Set(removed).size, 2)
  await runSmokeJob(queue, async () => ({ status: 'ok' }))
  assert.equal(removed.length, 2)
})
