import {
  contractDocumentResponseSchema,
  contractListQuerySchema,
  contractListResponseSchema,
  tagListResponseSchema,
  contractResponseSchema,
  createContractIntentSchema,
  contractParamsSchema,
  updateContractRequestSchema,
  deleteContractRequestSchema,
} from '@pactly/contracts'
import { type Request, input, organizationPath, noContent } from './transport'
export function contractsEndpoints(request: Request) {
  return {
    contracts: (organizationId: string, query: unknown) => {
      const params = new URLSearchParams()
      const filters = input(contractListQuerySchema, query)
      for (const [name, value] of Object.entries(filters))
        for (const item of [value].flat())
          if (item !== undefined && item !== '')
            params.append(name, String(item))
      return request(
        `${organizationPath(organizationId)}/contracts?${params}`,
        contractListResponseSchema,
      )
    },
    tags: (organizationId: string) =>
      request(
        organizationPath(organizationId) + '/tags',
        tagListResponseSchema,
      ),
    createContract: (organizationId: string, body: unknown) =>
      request(
        organizationPath(organizationId) + '/contracts',
        contractResponseSchema,
        input(createContractIntentSchema, body),
      ),
    updateContract: (
      organizationId: string,
      contractId: string,
      body: unknown,
    ) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) + '/contracts/' + ids.contractId,
        contractResponseSchema,
        input(updateContractRequestSchema, body),
        'PATCH',
      )
    },
    deleteContract: (
      organizationId: string,
      contractId: string,
      version: number,
    ) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) + '/contracts/' + ids.contractId,
        noContent,
        input(deleteContractRequestSchema, { version }),
        'DELETE',
      )
    },
    contractDocument: (organizationId: string, contractId: string) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) +
          '/contracts/' +
          ids.contractId +
          '/document',
        contractDocumentResponseSchema,
      )
    },
    contract: (organizationId: string, contractId: string) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      return request(
        organizationPath(ids.organizationId) + '/contracts/' + ids.contractId,
        contractResponseSchema,
      )
    },
  }
}
