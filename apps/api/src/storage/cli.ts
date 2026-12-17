import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { buffer } from 'node:stream/consumers'
import {
  isLoopback,
  readStorageEnv,
  type StorageEnv,
} from '../config/storage-env.js'
import { createStorage } from './storage-service.js'

async function smoke(
  storage: ReturnType<typeof createStorage>,
  env: StorageEnv,
) {
  const organizationId = randomUUID()
  const otherOrganizationId = randomUUID()
  const objectId = randomUUID()
  const original = randomBytes(64)
  const contentType = 'application/octet-stream'

  try {
    const key = await storage.putObject(
      organizationId,
      objectId,
      original,
      contentType,
    )
    const object = await storage.getObject(organizationId, objectId)
    assert(object)
    assert.deepEqual(await buffer(object.body), original)
    assert.equal(object.contentType, contentType)
    assert.equal(object.contentLength, original.length)

    const otherObject = await storage.getObject(otherOrganizationId, objectId)
    otherObject?.body.destroy()
    assert.equal(otherObject, undefined)

    const anonymous = await fetch(
      new URL(`/${env.S3_BUCKET}/${key}`, env.S3_ENDPOINT),
      {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      },
    )
    await anonymous.body?.cancel()
    assert.equal(anonymous.status, 403)
  } finally {
    await storage.deleteObject(organizationId, objectId)
  }

  const deleted = await storage.getObject(organizationId, objectId)
  deleted?.body.destroy()
  assert.equal(deleted, undefined)
}

const command = process.argv[2]
const env = readStorageEnv()
if (command !== 'init' && command !== 'smoke') {
  throw new Error('Use storage:init or storage:smoke')
}
if (
  command === 'smoke' &&
  (process.env.NODE_ENV === 'production' ||
    !isLoopback(new URL(env.S3_ENDPOINT).hostname))
) {
  throw new Error(
    'The storage smoke test requires a local development endpoint',
  )
}

const storage = createStorage(env)
try {
  await storage.initializeBucket()
  if (command === 'smoke') {
    await smoke(storage, env)
    process.stdout.write('Storage smoke test passed\n')
  } else {
    process.stdout.write(
      'Storage bucket exists. Bucket privacy and object permissions were not verified. Run pnpm storage:smoke for local verification.\n',
    )
  }
} catch {
  process.stderr.write(
    'Storage check failed. Check RustFS, the bucket, and its credentials.\n',
  )
  process.exitCode = 1
} finally {
  storage.close()
}
