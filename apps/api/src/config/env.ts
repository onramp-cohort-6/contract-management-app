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
