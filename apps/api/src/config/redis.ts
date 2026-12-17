import type { RedisOptions } from 'ioredis'

export function redisConnection(url: string): RedisOptions {
  const parsed = new URL(url)
  const db = Number(parsed.pathname.slice(1) || '0')
  const port = Number(parsed.port || '6379')
  if (
    !['redis:', 'rediss:'].includes(parsed.protocol) ||
    !parsed.hostname ||
    port === 0 ||
    !/^\/?\d*$/.test(parsed.pathname) ||
    !Number.isSafeInteger(db) ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('Invalid Redis connection URL')
  }

  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    port,
    db,
    username: decodeURIComponent(parsed.username) || undefined,
    password: decodeURIComponent(parsed.password) || undefined,
    tls: parsed.protocol === 'rediss:' ? {} : undefined,
    connectTimeout: 3000,
  }
}
