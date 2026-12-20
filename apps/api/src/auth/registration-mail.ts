import nodemailer from 'nodemailer'
import type { readSmtpEnv } from '../config/env.js'

export function createRegistrationMailer({
  from,
  ...options
}: ReturnType<typeof readSmtpEnv>) {
  const transport = nodemailer.createTransport({
    ...options,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
    dnsTimeout: 5000,
  })
  return async (email: string, token: string): Promise<void> => {
    await transport.sendMail({
      from,
      to: email,
      subject: 'Verify your Pactly registration',
      text: `Use this code to complete your Pactly registration. It expires in 15 minutes. If you did not request it, ignore this email.\n\nRegistration code: ${token}\n`,
    })
  }
}
