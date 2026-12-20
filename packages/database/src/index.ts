import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client.js'

// One client per long-running process; callers own its lifecycle.
export function createDatabase(databaseUrl: string) {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 3000,
  })
  return new PrismaClient({ adapter })
}

export type Database = ReturnType<typeof createDatabase>
export { Prisma } from './generated/prisma/client.js'
