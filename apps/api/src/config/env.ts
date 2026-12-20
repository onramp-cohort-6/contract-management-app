import 'dotenv/config'
import { z } from 'zod'
import { redisConnection } from './redis.js'

const queueEnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  REDIS_URL: z.url().refine((value) => {
    try {
      redisConnection(value)
      return true
    } catch {
      return false
    }
  }),
})

const envSchema = queueEnvSchema.extend({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }).refine((value) => {
    const url = URL.parse(value)
    return Boolean(url && (url.hostname || url.searchParams.get('host')))
  }),
})

function parseEnv<T extends z.ZodType>(schema: T, source: NodeJS.ProcessEnv) {
  const result = schema.safeParse(source)
  if (!result.success) {
    // Do not print input values: connection strings can include credentials.
    throw new Error(
      `Invalid configuration: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    )
  }
  return result.data
}

export function readEnv(source: NodeJS.ProcessEnv = process.env) {
  return parseEnv(envSchema, source)
}

export function readQueueEnv(source: NodeJS.ProcessEnv = process.env) {
  return parseEnv(queueEnvSchema, source)
}

const authEnvSchema = queueEnvSchema
  .pick({ NODE_ENV: true })
  .extend({
    AUTH_JWT_SECRET: z.string().regex(/^[0-9a-f]{64}$/i),
    AUTH_WEB_ORIGIN: z.url().refine((value) => {
      const url = URL.parse(value)
      return (
        url?.origin === value &&
        (url.protocol === 'https:' ||
          (url.protocol === 'http:' &&
            ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      )
    }),
  })
  .refine(
    ({ NODE_ENV, AUTH_WEB_ORIGIN }) =>
      NODE_ENV !== 'production' || AUTH_WEB_ORIGIN.startsWith('https://'),
    { path: ['AUTH_WEB_ORIGIN'] },
  )

export function readAuthEnv(source: NodeJS.ProcessEnv = process.env) {
  const env = parseEnv(authEnvSchema, source)
  return {
    key: Buffer.from(env.AUTH_JWT_SECRET, 'hex'),
    origin: env.AUTH_WEB_ORIGIN,
    secure: env.AUTH_WEB_ORIGIN.startsWith('https://'),
  }
}

const smtpEnvSchema = queueEnvSchema
  .pick({ NODE_ENV: true })
  .extend({
    SMTP_HOST: z.string().trim().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    SMTP_SECURITY: z.enum(['none', 'starttls', 'tls']).optional(),
    SMTP_FROM: z.email().optional(),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      for (const key of ['SMTP_HOST', 'SMTP_FROM'] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required in production',
          })
      }
    }
    const security =
      env.SMTP_SECURITY ?? (env.NODE_ENV === 'production' ? 'starttls' : 'none')
    if (
      security === 'none' &&
      (env.NODE_ENV === 'production' ||
        env.SMTP_USER ||
        !['127.0.0.1', 'localhost', '::1'].includes(
          env.SMTP_HOST ?? '127.0.0.1',
        ))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_SECURITY'],
        message:
          'Plain SMTP is limited to unauthenticated loopback development',
      })
    }
    if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_USER', 'SMTP_PASSWORD'],
        message: 'Supply both SMTP credentials',
      })
    }
  })

export function readSmtpEnv(source: NodeJS.ProcessEnv = process.env) {
  const env = parseEnv(smtpEnvSchema, source)
  const security =
    env.SMTP_SECURITY ?? (env.NODE_ENV === 'production' ? 'starttls' : 'none')
  return {
    host: env.SMTP_HOST ?? '127.0.0.1',
    port:
      env.SMTP_PORT ??
      (security === 'tls' ? 465 : security === 'starttls' ? 587 : 1025),
    secure: security === 'tls',
    requireTLS: security === 'starttls',
    ignoreTLS: security === 'none',
    from: env.SMTP_FROM ?? 'registration@pactly.local',
    auth:
      env.SMTP_USER && env.SMTP_PASSWORD
        ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
        : undefined,
  }
}
