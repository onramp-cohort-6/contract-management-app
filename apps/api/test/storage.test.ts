import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { readStorageEnv } from '../src/config/storage-env.js'
import { storageKey } from '../src/storage/storage-service.js'

const settings = {
  S3_ENDPOINT: 'http://127.0.0.1:19000',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'pactly-documents',
  S3_ACCESS_KEY_ID: 'test-key',
  S3_SECRET_ACCESS_KEY: 'test-secret',
}

test('storage accepts local HTTP and HTTPS endpoints', () => {
  assert.deepEqual(readStorageEnv(settings), settings)
  const S3_ENDPOINT = 'https://objects.example.com'
  assert.equal(
    readStorageEnv({ ...settings, S3_ENDPOINT }).S3_ENDPOINT,
    S3_ENDPOINT,
  )
})

test('storage rejects unsafe endpoints and invalid configuration without printing values', () => {
  for (const endpoint of [
    'file:///tmp/storage',
    'http://objects.example.com',
    'https://user:secret@objects.example.com',
    'https://objects.example.com/bucket',
    'https://objects.example.com?token=secret',
  ]) {
    assert.throws(
      () => readStorageEnv({ ...settings, S3_ENDPOINT: endpoint }),
      {
        message: 'Invalid storage configuration: S3_ENDPOINT',
      },
    )
  }
  assert.throws(
    () =>
      readStorageEnv({
        ...settings,
        S3_SECRET_ACCESS_KEY: 'secret',
        S3_BUCKET: 'Bad Bucket',
      }),
    {
      message: 'Invalid storage configuration: S3_BUCKET, S3_SECRET_ACCESS_KEY',
    },
  )
})

test('storage keys separate organizations and accept UUIDs only', () => {
  const first = '1df86385-38df-43b0-908f-306c6a1d0cdc'
  const second = '2dc74bc3-1ebc-41ed-acd1-07f0bcb49203'
  const object = 'a6f11c8a-77bc-499a-8ddb-173d1a2c5096'
  assert.equal(
    storageKey(first.toUpperCase(), object),
    `organizations/${first}/${object}`,
  )
  assert.notEqual(storageKey(first, object), storageKey(second, object))
  assert.throws(() => storageKey('organization/../other', object))
  assert.throws(() => storageKey(first, 'agreement.pdf'))
})

test('storage init reports bucket availability without claiming to verify its permissions', async () => {
  const requests: string[] = []
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    response.writeHead(request.method === 'HEAD' ? 200 : 403).end()
  }).listen(0, '127.0.0.1')

  try {
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        '--import',
        'tsx',
        fileURLToPath(new URL('../src/storage/cli.ts', import.meta.url)),
        'init',
      ],
      {
        env: {
          ...process.env,
          ...settings,
          NODE_ENV: 'test',
          S3_ENDPOINT: `http://127.0.0.1:${address.port}`,
        },
        timeout: 15_000,
      },
    )
    assert.match(
      stdout,
      /Bucket privacy and object permissions were not verified/,
    )
    assert.deepEqual(requests, ['HEAD /pactly-documents/'])
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
