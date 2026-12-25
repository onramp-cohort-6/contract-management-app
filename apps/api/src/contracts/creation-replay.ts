import type { Prisma } from '@pactly/database'
import { HttpError } from '../http-error.js'
import { readContract, detailResponse } from './records.js'
export async function replayCreation(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actorId: string,
  requestId: string,
  creationDigest: string | undefined,
  error: unknown,
) {
  // Keep edits and deletion out of the gap between Prisma's row and
  // relation reads. Concurrent replays can share this lock.
  const [existing] = await tx.$queryRaw<
    { id: string; creationDigest: string; deletedAt: Date | null }[]
  >`
              SELECT id, creation_digest AS "creationDigest", deleted_at AS "deletedAt"
              FROM contracts
              WHERE tenant_id = ${tenantId}::uuid
                AND created_by = ${actorId}::uuid
                AND creation_request_id = ${requestId}::uuid
              FOR SHARE
            `
  if (!existing) throw error
  if (existing.creationDigest !== creationDigest)
    throw new HttpError(
      409,
      'This creation request already has different details',
      'contract_creation_conflict',
    )
  if (existing.deletedAt)
    throw new HttpError(
      404,
      'The contract was deleted',
      'contract_creation_unavailable',
    )
  const contract = detailResponse(await readContract(tx, tenantId, existing.id))
  return { contract, created: false }
}
