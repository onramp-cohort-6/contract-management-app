import type { readSmtpEnv } from '../config/env.js'
import { createMailer } from '../mailer.js'
export function createRegistrationMailer(
  config: ReturnType<typeof readSmtpEnv>,
) {
  const send = createMailer(config)
  return (email: string, token: string) =>
    send(
      email,
      'Verify your Pactly registration',
      `Use this code to complete your Pactly registration. It expires in 15 minutes. If you did not request it, ignore this email.\n\nRegistration code: ${token}\n`,
    )
}
