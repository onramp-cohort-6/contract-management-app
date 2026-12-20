import { createHash, randomBytes } from 'node:crypto'
import { Algorithm, hash, verify } from '@node-rs/argon2'
import { errors, jwtVerify, SignJWT } from 'jose'
import { z } from 'zod'

export const accessLifetime = 5 * 60
export const sessionLifetime = 7 * 24 * 60 * 60

const passwordOptions = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
}
// Use the same verification cost when an email has no account.
const dummyHash =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'

export function hashPassword(password: string) {
  return hash(password, passwordOptions)
}

export async function verifyPassword(password: string, stored?: string) {
  const validHash = stored?.startsWith('$argon2id$') ? stored : undefined
  const matches = await verify(validHash ?? dummyHash, password)
  return Boolean(validHash && matches)
}

export function digestToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function refreshDigest(token: string | undefined) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return undefined
  return digestToken(token)
}

export function newOpaqueToken() {
  const token = randomBytes(32).toString('hex')
  return { token, digest: digestToken(token) }
}

const issuer = 'pactly'
const audience = 'pactly-api'
const claimsSchema = z.object({ sub: z.uuid(), sid: z.uuid() })

export function accessTokens(key: Uint8Array) {
  return {
    issue(userId: string, sessionId: string, expiresAt: Date) {
      const now = Math.floor(Date.now() / 1000)
      return new SignJWT({ sid: sessionId })
        .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(userId)
        .setIssuedAt(now)
        .setExpirationTime(
          Math.min(
            now + accessLifetime,
            Math.floor(expiresAt.getTime() / 1000),
          ),
        )
        .sign(key)
    },
    async verify(token: string | undefined) {
      if (!token) return null
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'],
          typ: 'at+jwt',
          issuer,
          audience,
          requiredClaims: ['iat', 'exp', 'sub', 'sid'],
        })
        return claimsSchema.safeParse(payload).data ?? null
      } catch (error) {
        if (error instanceof errors.JOSEError) return null
        throw error
      }
    },
  }
}
