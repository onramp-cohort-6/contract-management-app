import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { organizationMemberResponseSchema } from '@pactly/contracts'
import { createDatabase } from '@pactly/database'
import { HttpError } from '../src/http-error.js'
import { createInvitationService } from '../src/organizations/invitation-service.js'
import { createOrganizationService } from '../src/organizations/service.js'

const url = process.env.TEST_DATABASE_URL
assert(
  url,
  'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database',
)

test('Owner offboarding with outstanding invitations', async (t) => {
  const db = createDatabase(url)
  const prefix = `offboarding-${randomUUID()}`
  const email = (name: string) => `${prefix}-${name}@example.com`
  const tokens = new Map<string, string>()
  const invitations = createInvitationService(
    db,
    async (email, _subject, text) => {
      const token = /Invitation code: ([a-f0-9]{64})/.exec(text)?.[1]
      assert(token)
      tokens.set(email, token)
    },
  )
  const organizations = createOrganizationService(db)
  t.after(async () => {
    try {
      const filter = { name: { startsWith: prefix } }
      await db.$transaction([
        db.invitation.deleteMany({ where: { organization: filter } }),
        db.membership.deleteMany({ where: { organization: filter } }),
        db.organization.deleteMany({ where: filter }),
        db.user.deleteMany({ where: { email: { startsWith: prefix } } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })

  function createUser(name: string) {
    return db.user.create({
      data: {
        name,
        email: email(name),
        emailVerifiedAt: new Date(),
        passwordHash: 'unused fixture',
      },
    })
  }
  const [admin, issuer] = await Promise.all([
    createUser('admin'),
    createUser('issuer'),
  ])

  async function workspace(name: string, solo = false) {
    const org = await db.organization.create({
      data: {
        name: `${prefix}-${name}`,
        memberships: {
          create: solo
            ? [{ userId: issuer.id, role: 'owner' }]
            : [
                { userId: issuer.id, role: 'owner' },
                { userId: admin.id, role: 'owner' },
              ],
        },
      },
    })
    const membership = await db.membership.findUniqueOrThrow({
      where: { tenantId_userId: { tenantId: org.id, userId: issuer.id } },
    })
    return { id: org.id, membershipId: membership.id }
  }
  async function issue(tenantId: string, name: string, actorId = issuer.id) {
    const recipient = email(name)
    const { invitation } = await invitations.create(tenantId, actorId, {
      email: recipient,
      role: 'owner',
    })
    const token = tokens.get(recipient)
    assert(token)
    return { id: invitation.id, token }
  }
  function record(id: string) {
    return db.invitation.findUniqueOrThrow({ where: { id } })
  }
  function currentRole(tenantId: string, userId: string) {
    return db.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      select: { role: true },
    })
  }
  const status = (expected: number) => (error: unknown) =>
    error instanceof HttpError && error.status === expected

  await t.test(
    'demotion revokes only that Owner’s pending invitations in the affected tenant',
    async () => {
      const org = await workspace('demote')
      const other = await workspace('elsewhere')
      const pending = await issue(org.id, 'pending')
      const elsewhere = await issue(other.id, 'pending')
      const anotherIssuer = await issue(org.id, 'other-issuer', admin.id)
      const expired = await issue(org.id, 'expired')
      await db.invitation.update({
        where: { id: expired.id },
        data: { createdAt: new Date(0), expiresAt: new Date(1) },
      })
      const alreadyRevoked = await issue(org.id, 'revoked')
      await invitations.revoke(org.id, issuer.id, alreadyRevoked.id)
      const recipient = await createUser('accepted')
      const accepted = await issue(org.id, 'accepted')
      await invitations.accept(accepted.token, recipient.id)
      const preserved = [
        elsewhere.id,
        anotherIssuer.id,
        expired.id,
        alreadyRevoked.id,
        accepted.id,
      ]
      const before = await Promise.all(preserved.map(record))

      await organizations.changeMemberRole(
        org.id,
        admin.id,
        org.membershipId,
        'editor',
      )
      const revoked = await record(pending.id)
      assert(revoked.revokedAt)
      assert.equal(revoked.acceptedAt, null)
      assert.deepEqual(await Promise.all(preserved.map(record)), before)
      assert.deepEqual(await currentRole(org.id, recipient.id), {
        role: 'owner',
      })
      assert.deepEqual(await currentRole(other.id, issuer.id), {
        role: 'owner',
      })

      await organizations.changeMemberRole(
        org.id,
        admin.id,
        org.membershipId,
        'owner',
      )
      await assert.rejects(
        invitations.register({
          token: pending.token,
          name: 'Pending',
          password: 'long fixture password',
        }),
        status(400),
      )
      assert.deepEqual(await record(pending.id), revoked)
      assert.equal(
        (await record((await issue(org.id, 'pending')).id)).revokedAt,
        null,
      )
    },
  )

  await t.test(
    'removal and self-demotion each revoke the affected Owner’s pending invitations',
    async () => {
      const removed = await workspace('remove')
      const recipient = await createUser('removed')
      const removedInvitation = await issue(removed.id, 'removed')
      await organizations.removeMember(
        removed.id,
        admin.id,
        removed.membershipId,
      )
      assert.equal(await currentRole(removed.id, issuer.id), null)
      assert((await record(removedInvitation.id)).revokedAt)
      await assert.rejects(
        invitations.accept(removedInvitation.token, recipient.id),
        status(400),
      )
      assert.equal(await currentRole(removed.id, recipient.id), null)

      const demoted = await workspace('self')
      const selfInvitation = await issue(demoted.id, 'self')
      await organizations.changeMemberRole(
        demoted.id,
        issuer.id,
        demoted.membershipId,
        'viewer',
      )
      assert.deepEqual(await currentRole(demoted.id, issuer.id), {
        role: 'viewer',
      })
      assert((await record(selfInvitation.id)).revokedAt)
    },
  )

  await t.test(
    'last-owner checks and transaction rollback preserve pending invitations',
    async (context) => {
      const solo = await workspace('solo', true)
      const soloInvitation = await issue(solo.id, 'solo')
      await assert.rejects(
        organizations.removeMember(solo.id, issuer.id, solo.membershipId),
        status(409),
      )
      await assert.rejects(
        organizations.changeMemberRole(
          solo.id,
          issuer.id,
          solo.membershipId,
          'viewer',
        ),
        status(409),
      )
      assert.equal((await record(soloInvitation.id)).revokedAt, null)

      const org = await workspace('rollback')
      const invitation = await issue(org.id, 'rollback')
      const validation = context.mock.method(
        organizationMemberResponseSchema,
        'parse',
        () => {
          throw new Error('Fixture response validation failure')
        },
      )
      await assert.rejects(
        organizations.changeMemberRole(
          org.id,
          admin.id,
          org.membershipId,
          'editor',
        ),
        /Fixture response validation failure/,
      )
      assert.equal(validation.mock.callCount(), 1)
      assert.deepEqual(await currentRole(org.id, issuer.id), { role: 'owner' })
      assert.equal((await record(invitation.id)).revokedAt, null)
    },
  )

  await t.test(
    'concurrent redemption and removal leave exactly one final invitation state',
    async () => {
      const org = await workspace('redeem-race')
      const recipient = await createUser('redeem-race')
      const invitation = await issue(org.id, 'redeem-race')
      const [redeem, removal] = await Promise.allSettled([
        invitations.accept(invitation.token, recipient.id),
        organizations.removeMember(org.id, admin.id, org.membershipId),
      ])
      assert.equal(removal.status, 'fulfilled')
      const saved = await record(invitation.id)
      if (redeem.status === 'fulfilled') {
        assert(saved.acceptedAt)
        assert.equal(saved.revokedAt, null)
        assert.deepEqual(await currentRole(org.id, recipient.id), {
          role: 'owner',
        })
      } else {
        assert(status(400)(redeem.reason))
        assert(saved.revokedAt)
        assert.equal(saved.acceptedAt, null)
        assert.equal(await currentRole(org.id, recipient.id), null)
      }
    },
  )

  await t.test(
    'concurrent issuance and demotion cannot leave an outstanding invitation',
    async () => {
      const org = await workspace('issue-race')
      const recipient = email('issue-race')
      const [creation, demotion] = await Promise.allSettled([
        invitations.create(org.id, issuer.id, {
          email: recipient,
          role: 'owner',
        }),
        organizations.changeMemberRole(
          org.id,
          admin.id,
          org.membershipId,
          'editor',
        ),
      ])
      assert.equal(demotion.status, 'fulfilled')
      if (creation.status === 'fulfilled') {
        assert((await record(creation.value.invitation.id)).revokedAt)
      } else {
        assert(status(403)(creation.reason))
      }
      assert.equal(
        await db.invitation.count({
          where: { tenantId: org.id, email: recipient, revokedAt: null },
        }),
        0,
      )
    },
  )
})
