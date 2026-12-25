import nodemailer from 'nodemailer'
import type { readSmtpEnv } from './config/env.js'

export function createMailer({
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
  return async (to: string, subject: string, text: string): Promise<void> => {
    await transport.sendMail({ from, to, subject, text })
  }
}
