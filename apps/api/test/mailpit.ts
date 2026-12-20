import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { readSmtpEnv } from '../src/config/env.js'

const mailpit = process.env.TEST_MAILPIT_URL
assert(
  mailpit && process.env.TEST_SMTP_PORT,
  'Set TEST_MAILPIT_URL and TEST_SMTP_PORT for disposable Mailpit',
)
export const mailSmtp = readSmtpEnv({ SMTP_PORT: process.env.TEST_SMTP_PORT })

const messageList = z.object({
  messages: z.array(
    z.object({
      ID: z.string(),
      To: z.array(z.object({ Address: z.string() })),
    }),
  ),
})

export async function mailbox(email: string) {
  const response = await fetch(new URL('/api/v1/messages?limit=100', mailpit))
  assert.equal(response.status, 200)
  return messageList
    .parse(await response.json())
    .messages.filter(({ To }) => To.some(({ Address }) => Address === email))
}

export async function readMailCode(
  email: string,
  kind: 'Registration' | 'Invitation',
  previous?: string,
) {
  const pattern = new RegExp(`${kind} code: ([a-f0-9]{64})`)
  for (let i = 0; i < 100; i++) {
    for (const { ID } of await mailbox(email)) {
      const response = await fetch(new URL(`/api/v1/message/${ID}`, mailpit))
      assert.equal(response.status, 200)
      const { Text } = z
        .object({ Text: z.string() })
        .parse(await response.json())
      const code = pattern.exec(Text)?.[1]
      if (code && code !== previous) return code
    }
    await delay(50)
  }
  assert.fail(
    `Mailpit did not receive an email with a ${kind.toLowerCase()} code`,
  )
}
