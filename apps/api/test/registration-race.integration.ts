import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createDatabase } from '@pactly/database'
import { createRegistrationMailer } from '../src/auth/registration-mail.js'
import { createMailer } from '../src/mailer.js'
import { createRegistrationService } from '../src/auth/registration-service.js'
import { HttpError } from '../src/http-error.js'
import { createInvitationService } from '../src/organizations/invitation-service.js'
import { waitForBlockedTransaction } from './lock-wait.js'
import { mailSmtp, readMailCode } from './mailpit.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)

test('verified registration and invited registration share one account identity', async (t) => {
  const db = createDatabase(url)
  const prefix = `registration-race-${randomUUID()}`
  const registration = createRegistrationService(
    db,
    createRegistrationMailer(mailSmtp),
  )
  const invitations = createInvitationService(db, createMailer(mailSmtp))
  const emailFor = (name: string) => `${prefix}-${name}@example.com`
  t.after(async () => {
    try {
      const filter = { name: { startsWith: prefix } }
      await db.$transaction([
        db.registrationVerification.deleteMany({
          where: { email: { startsWith: prefix } },
        }),
        db.invitation.deleteMany({ where: { organization: filter } }),
        db.membership.deleteMany({ where: { organization: filter } }),
        db.organization.deleteMany({ where: filter }),
        db.user.deleteMany({ where: { email: { startsWith: prefix } } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })
  const owner = await db.user.create({
    data: {
      email: emailFor('owner'),
      name: 'Owner',
      passwordHash: 'unused fixture',
    },
  })
  const invitingOrg = await db.organization.create({
    data: {
      name: `${prefix}-inviter`,
      memberships: { create: { userId: owner.id, role: 'owner' } },
    },
  })

  for (const winner of ['verified', 'invited'] as const) {
    await t.test(
      `only ${winner} registration commits when it wins the race`,
      async () => {
        const email = emailFor(winner)
        const name = 'Fixture registrant'
        const password = 'valid fixture password'
        const organization = { name: `${prefix}-${winner}-new-org` }
        const { invitation } = await invitations.create(
          invitingOrg.id,
          owner.id,
          { email, role: 'editor' },
        )
        await registration.requestEmail(email)
        const [invitedToken, verifiedToken] = await Promise.all([
          readMailCode(email, 'Invitation'),
          readMailCode(email, 'Registration'),
        ])
        const verified = () =>
          registration.complete({
            email,
            token: verifiedToken,
            name,
            password,
            organization,
          })
        const invited = () =>
          invitations.register({ token: invitedToken, name, password })

        const { user, losingAttempt } = await db.$transaction(
          async (tx) => {
            const [{ pid }] = await tx.$queryRaw<
              { pid: number }[]
            >`SELECT pg_backend_pid() AS pid`
            // Hold only the loser's first write lock so both requests overlap in PostgreSQL.
            if (winner === 'verified') {
              await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${invitingOrg.id}::uuid FOR UPDATE`
            } else {
              await tx.$queryRaw`SELECT email FROM registration_verifications WHERE email = ${email} FOR UPDATE`
            }
            const losingAttempt = Promise.allSettled([
              winner === 'verified' ? invited() : verified(),
            ])
            await waitForBlockedTransaction(db, pid)
            const { user } = await (winner === 'verified'
              ? verified()
              : invited())
            return { user, losingAttempt }
          },
          { timeout: 10_000 },
        )
        const [loser] = await losingAttempt
        assert(loser.status === 'rejected' && loser.reason instanceof HttpError)
        assert.equal(loser.reason.status, winner === 'verified' ? 409 : 400)
        assert.equal(await db.user.count({ where: { email } }), 1)
        const saved = await db.user.findUniqueOrThrow({ where: { email } })
        assert.equal(saved.id, user.id)
        assert(saved.emailVerifiedAt)
        assert.equal(
          await db.organization.count({ where: { name: organization.name } }),
          winner === 'verified' ? 1 : 0,
        )
        assert.equal(
          await db.membership.count({ where: { userId: user.id } }),
          1,
        )
        const proof = await db.registrationVerification.findUnique({
          where: { email },
        })
        const grant = await db.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        })

        if (winner === 'verified') {
          assert.equal(proof, null)
          assert.equal(grant.acceptedAt, null)
          assert.equal(grant.revokedAt, null)
          assert.deepEqual(await invitations.accept(invitedToken, user.id), {
            organizationId: invitingOrg.id,
            role: 'editor',
          })
          assert.equal(
            await db.membership.count({ where: { userId: user.id } }),
            2,
          )
        } else {
          assert(proof)
          assert(grant.acceptedAt)
          const membership = await db.membership.findFirstOrThrow({
            where: { userId: user.id },
          })
          assert.deepEqual(
            [membership.tenantId, membership.role],
            [invitingOrg.id, 'editor'],
          )
        }
      },
    )
  }
})
