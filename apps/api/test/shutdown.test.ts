import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

function runShutdown(database: string) {
  const moduleUrl = new URL('../src/shutdown.ts', import.meta.url).href
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `import { installShutdown } from ${JSON.stringify(moduleUrl)}
    installShutdown(
      {
        close: (done) => { console.log('HTTP closed'); setImmediate(done) },
        closeAllConnections: () => console.log('HTTP connections closed'),
      },
      () => console.log('Redis disconnected'),
      async () => { console.log('Prisma disconnect'); ${database} },
      100,
    )
    process.emit('SIGTERM')
    process.emit('SIGTERM')
    process.emit('SIGINT')`,
    ],
    { encoding: 'utf8', timeout: 5000 },
  )
  assert.ifError(result.error)
  assert.equal(result.signal, null)
  return result
}

const cleanup = [
  'HTTP closed',
  'HTTP connections closed',
  'Redis disconnected',
  'Prisma disconnect',
]

test('repeated signals run the normal cleanup once', () => {
  const result = runShutdown('')
  assert.equal(result.status, 0)
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), cleanup)
  assert.equal(result.stderr, '')
})

test('the shutdown deadline terminates a process with a hanging Prisma disconnect', () => {
  const result = runShutdown('await new Promise(() => {})')
  assert.equal(result.status, 1)
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), cleanup)
  assert.match(result.stderr, /API shutdown exceeded its deadline/)
})
