import type { Database } from '@pactly/database'
import type { AuthUser } from '@pactly/contracts'
import {
  accessTokens,
  newRefreshToken,
  refreshDigest,
  sessionLifetime,
  verifyPassword,
} from './credentials.js'

const publicUser = { id: true, email: true, name: true } as const

export function createSessionService(db: Database, key: Uint8Array) {
  const access = accessTokens(key)

  async function sessionFromCookies(
    refreshToken: string | undefined,
    accessToken: string | undefined,
  ) {
    const digest = refreshDigest(refreshToken)
    const refresh = digest
      ? await db.refreshToken.findUnique({
          where: { digest },
          select: { sessionId: true },
        })
      : null
    return refresh?.sessionId ?? (await access.verify(accessToken))?.sid
  }

  async function credentials(
    sessionId: string,
    user: AuthUser,
    expiresAt: Date,
    refreshToken: string,
  ) {
    return {
      user,
      accessToken: await access.issue(user.id, sessionId, expiresAt),
      refreshToken,
      expiresAt,
    }
  }

  return {
    async login(
      email: string,
      password: string,
      refreshToken: string | undefined,
      accessToken: string | undefined,
    ) {
      const matches = await db.$queryRaw<
        { id: string; passwordHash: string }[]
      >`
        SELECT id, password_hash AS "passwordHash"
        FROM users
        WHERE lower(email COLLATE "C") = ${email}
        LIMIT 2
      `
      // A legacy case collision must never pick one of two accounts.
      const account = matches.length === 1 ? matches[0] : undefined
      const valid = await verifyPassword(password, account?.passwordHash)
      if (!account || !valid) return null

      const previous = await sessionFromCookies(refreshToken, accessToken)
      const refresh = newRefreshToken()
      const session = await db.$transaction(async (tx) => {
        if (previous) {
          await tx.session.updateMany({
            where: { id: previous, revokedAt: null },
            data: { revokedAt: new Date() },
          })
        }
        return tx.session.create({
          data: {
            userId: account.id,
            expiresAt: new Date(Date.now() + sessionLifetime * 1000),
            refreshTokens: { create: { digest: refresh.digest } },
          },
          select: { id: true, expiresAt: true, user: { select: publicUser } },
        })
      })
      return credentials(
        session.id,
        session.user,
        session.expiresAt,
        refresh.token,
      )
    },

    async refresh(token: string | undefined) {
      const digest = refreshDigest(token)
      if (!digest) return null

      const next = newRefreshToken()
      const rotated = await db.$transaction(
        async (tx) => {
          // Serialize rotation and logout on the session row. Read token state
          // after taking the lock so a concurrent refresh sees the consumed token.
          const [locked] = await tx.$queryRaw<{ id: string }[]>`
            SELECT s.id FROM sessions s
            JOIN refresh_tokens r ON r.session_id = s.id
            WHERE r.digest = ${digest}
            FOR UPDATE OF s
          `
          if (!locked) return null
          const current = await tx.refreshToken.findUnique({
            where: { digest },
            include: { session: { include: { user: { select: publicUser } } } },
          })
          const now = new Date()
          if (
            !current ||
            current.session.revokedAt ||
            current.session.expiresAt <= now
          )
            return null

          if (current.consumedAt) {
            await tx.session.update({
              where: { id: locked.id },
              data: { revokedAt: now },
            })
            // Commit revocation before returning an authentication error.
            return null
          }

          await tx.refreshToken.update({
            where: { digest },
            data: { consumedAt: now },
          })
          await tx.refreshToken.create({
            data: { sessionId: locked.id, digest: next.digest },
          })
          return current.session
        },
        { isolationLevel: 'ReadCommitted' },
      )
      if (!rotated) return null
      return credentials(
        rotated.id,
        rotated.user,
        rotated.expiresAt,
        next.token,
      )
    },

    async authenticate(token: string | undefined) {
      const claims = await access.verify(token)
      if (!claims) return null
      const session = await db.session.findFirst({
        where: {
          id: claims.sid,
          userId: claims.sub,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { user: { select: publicUser } },
      })
      return session?.user ?? null
    },

    async logout(
      refreshToken: string | undefined,
      accessToken: string | undefined,
    ) {
      const sessionId = await sessionFromCookies(refreshToken, accessToken)
      if (sessionId) {
        await db.session.updateMany({
          where: { id: sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
      }
    },
  }
}
