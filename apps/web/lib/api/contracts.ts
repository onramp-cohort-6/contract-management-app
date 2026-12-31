import {
  contractDocumentResponseSchema,
  contractListQuerySchema,
  contractListResponseSchema,
  tagListResponseSchema,
  contractResponseSchema,
  contractUploadResponseSchema,
  createContractIntentSchema,
  contractParamsSchema,
  updateContractRequestSchema,
  deleteContractRequestSchema,
} from '@pactly/contracts'
import { ApiError } from './errors'
import {
  type Request,
  type Respond,
  fileTimeout,
  input,
  organizationPath,
  noContent,
} from './transport'
export function contractsEndpoints(request: Request, respond: Respond) {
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
    uploadContractPdf: (organizationId: string, file: File) => {
      const form = new FormData()
      form.set('file', file)
      return request(
        organizationPath(organizationId) + '/contracts/pdf-uploads',
        contractUploadResponseSchema,
        form,
      )
    },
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
    downloadContractPdf: async (
      organizationId: string,
      contractId: string,
      versionNumber: number,
    ) => {
      const ids = input(contractParamsSchema, { organizationId, contractId })
      const response = await respond(
        organizationPath(ids.organizationId) +
          '/contracts/' +
          ids.contractId +
          '/document/pdf?versionNumber=' +
          versionNumber,
        'GET',
        undefined,
        fileTimeout,
      )
      return response.blob().catch(() => {
        throw new ApiError('The download was interrupted. Please try again.')
      })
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
