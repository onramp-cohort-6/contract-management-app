import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { decodeJwt } from 'jose'
import {
  accessTokens,
  hashPassword,
  newRefreshToken,
  refreshDigest,
  verifyPassword,
} from '../src/auth/credentials.js'
import { readAuthEnv } from '../src/config/env.js'

test('passwords use salted Argon2id hashes and unknown accounts never verify', async () => {
  const password = 'fixture password'
  const stored = await hashPassword(password)
  assert.match(stored, /^\$argon2id\$/)
  assert.notEqual(stored, await hashPassword(password))
  assert.equal(await verifyPassword(password, stored), true)
  assert.equal(await verifyPassword('wrong', stored), false)
  assert.equal(await verifyPassword(password), false)
})

test('JWTs carry session identity, expire, and require the configured signing key', async () => {
  const jwt = accessTokens(randomBytes(32))
  const sub = randomUUID()
  const sid = randomUUID()
  const token = await jwt.issue(sub, sid, new Date(Date.now() + 600_000))
  assert.deepEqual(await jwt.verify(token), { sub, sid })
  const claims = decodeJwt(token)
  assert(claims.exp !== undefined && claims.iat !== undefined)
  assert.equal(claims.exp - claims.iat, 5 * 60)
  assert.deepEqual(Object.keys(claims).sort(), [
    'aud',
    'exp',
    'iat',
    'iss',
    'sid',
    'sub',
  ])
  const sessionEnd = new Date(Date.now() + 60_000)
  const nearExpiry = await jwt.issue(sub, sid, sessionEnd)
  assert.equal(
    decodeJwt(nearExpiry).exp,
    Math.floor(sessionEnd.getTime() / 1000),
  )
  assert.equal(await accessTokens(randomBytes(32)).verify(token), null)
  assert.equal(await jwt.verify(await jwt.issue(sub, sid, new Date(0))), null)
})

test('refresh tokens are random and lookup uses their digest', () => {
  const first = newRefreshToken()
  assert.notEqual(first.token, newRefreshToken().token)
  assert.notEqual(first.token, first.digest)
  assert.equal(refreshDigest(first.token), first.digest)
  assert.equal(refreshDigest('invalid'), undefined)
})

test('auth configuration requires a signing key and an HTTPS production origin', () => {
  const env = {
    NODE_ENV: 'production',
    AUTH_WEB_ORIGIN: 'http://localhost:4000',
    AUTH_JWT_SECRET: randomBytes(32).toString('hex'),
  }
  assert.throws(() => readAuthEnv(env), /AUTH_WEB_ORIGIN/)
  assert.throws(
    () => readAuthEnv({ ...env, AUTH_JWT_SECRET: undefined }),
    /AUTH_JWT_SECRET/,
  )
  assert.equal(
    readAuthEnv({ ...env, AUTH_WEB_ORIGIN: 'https://app.example.com' }).secure,
    true,
  )
})
