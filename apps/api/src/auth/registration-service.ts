import type { RegisterRequest } from '@pactly/contracts'
import { Prisma, type Database } from '@pactly/database'
import { HttpError } from '../http-error.js'
import { createOwnedOrganization } from '../organizations/service.js'
import { digestToken, hashPassword, newOpaqueToken } from './credentials.js'

function invalidProof() {
  return new HttpError(400, 'Invalid or expired registration token')
}

export function createRegistrationService(
  db: Database,
  sendCode: (email: string, token: string) => Promise<void>,
) {
  return {
    async requestEmail(email: string) {
      const { token, digest } = newOpaqueToken()
      // Keep an issued code usable until it expires. Concurrent requests to
      // the same address must not rotate it or send another copy.
      const issued = await db.$executeRaw`
        INSERT INTO registration_verifications (email, digest, expires_at)
        SELECT ${email}, ${digest}, clock_timestamp() + interval '15 minutes'
        WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ${email})
        ON CONFLICT (email) DO UPDATE
        SET digest = EXCLUDED.digest, expires_at = EXCLUDED.expires_at
        WHERE registration_verifications.expires_at <= clock_timestamp()
      `
      if (!issued) return

      // Keep the public outcome independent of the SMTP round trip.
      void sendCode(email, token).catch(async () => {
        process.stderr.write('Registration email delivery failed\n')
        try {
          // Release only this attempt. A retry may already have issued a new code.
          await db.registrationVerification.deleteMany({
            where: { email, digest },
          })
        } catch {
          process.stderr.write('Registration email retry was not released\n')
        }
      })
    },

    async complete({
      email,
      token,
      password,
      name,
      organization,
    }: RegisterRequest) {
      const digest = digestToken(token)
      const candidate = await db.registrationVerification.findUnique({
        where: { email, digest, expiresAt: { gt: new Date() } },
        select: { email: true },
      })
      if (!candidate) throw invalidProof()
      const passwordHash = await hashPassword(password)

      return db.$transaction(async (tx) => {
        const [proof] = await tx.$queryRaw<{ verifiedAt: Date }[]>`
          DELETE FROM registration_verifications
          WHERE email = ${email} AND digest = ${digest} AND expires_at > clock_timestamp()
          RETURNING clock_timestamp() AS "verifiedAt"
        `
        if (!proof) throw invalidProof()
        const user = await tx.user
          .create({
            data: {
              email,
              name,
              passwordHash,
              emailVerifiedAt: proof.verifiedAt,
            },
            select: { id: true, email: true, name: true },
          })
          .catch((error: unknown) => {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === 'P2002'
            ) {
              throw invalidProof()
            }
            throw error
          })
        const owned = await createOwnedOrganization(tx, user.id, organization)
        return { user, organization: owned }
      })
    },
  }
}
