import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

for (const dir of ['apps/api', 'apps/web', 'packages/database']) {
  const source = new URL(`../${dir}/.env.example`, import.meta.url)
  const target = new URL(`../${dir}/.env`, import.meta.url)
  try {
    const template = readFileSync(source, 'utf8')
    const config = template.replace(
      /^AUTH_JWT_SECRET=$/m,
      () => `AUTH_JWT_SECRET=${randomBytes(32).toString('hex')}`,
    )
    writeFileSync(target, config, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error
  }
}

const storageExample = new URL('../.env.example', import.meta.url)
const storageEnv = new URL('../.env', import.meta.url)
const storageConfig = readFileSync(storageExample, 'utf8')
  .replace(
    /^S3_ACCESS_KEY_ID=$/m,
    `S3_ACCESS_KEY_ID=pactly-${randomBytes(8).toString('hex')}`,
  )
  .replace(
    /^S3_SECRET_ACCESS_KEY=$/m,
    `S3_SECRET_ACCESS_KEY=${randomBytes(24).toString('hex')}`,
  )

try {
  writeFileSync(storageEnv, storageConfig, { flag: 'wx', mode: 0o600 })
} catch (error) {
  if (error?.code !== 'EEXIST') throw error
}
