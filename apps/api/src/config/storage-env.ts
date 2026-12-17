import 'dotenv/config'
import { readFileSync } from 'node:fs'
import { parse } from 'dotenv'
import { z } from 'zod'

export function isLoopback(hostname: string) {
  return ['127.0.0.1', '[::1]', 'localhost'].includes(hostname)
}

const storageEnvSchema = z.object({
  S3_ENDPOINT: z.url({ protocol: /^https?$/ }).refine((value) => {
    const url = URL.parse(value)
    return Boolean(
      url &&
      (url.protocol === 'https:' || isLoopback(url.hostname)) &&
      url.pathname === '/' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    )
  }),
  S3_REGION: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)+$/),
  S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
  S3_ACCESS_KEY_ID: z.string().min(3).regex(/^\S+$/),
  S3_SECRET_ACCESS_KEY: z.string().min(8).regex(/^\S+$/),
})

export type StorageEnv = z.infer<typeof storageEnvSchema>

function loadStorageEnv(): NodeJS.ProcessEnv {
  const source = process.env
  if (source.NODE_ENV === 'production') return source

  try {
    const rootEnv = readFileSync(new URL('../../../../.env', import.meta.url))
    return { ...parse(rootEnv), ...source }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return source
    }
    throw error
  }
}

export function readStorageEnv(
  source: NodeJS.ProcessEnv = loadStorageEnv(),
): StorageEnv {
  const result = storageEnvSchema.safeParse(source)
  if (!result.success) {
    const keys = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ]
    throw new Error(`Invalid storage configuration: ${keys.join(', ')}`)
  }
  return result.data
}
