'use client'
import { useEffect, useRef } from 'react'
import { Download } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { templateFilename, type ContractRecord } from '@pactly/contracts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { saveFile } from '@/lib/save-file'
import { ApiError, errorMessage } from '@/lib/api-client'
import type { AccountRequest } from '@/features/auth/session-client'
import type { ContractActions } from '../account-actions'
import { documentOptions, type ContractScope } from '../account-queries'
import { AgreementEditor } from './agreement-editor'
import { LoadFailure } from './load-failure'

export function AccountDocument({
  contract,
  scope,
  request,
  reconcile,
  edit,
  reload,
}: {
  contract: ContractRecord
  scope: ContractScope
  request: AccountRequest
  reconcile: () => Promise<void>
  edit: ContractActions['editDocument']
  reload: () => void
}) {
  const query = useQuery(documentOptions(scope, request, contract.id))
  const download = useMutation({
    mutationFn: async (file: { versionNumber: number; filename: string }) =>
      saveFile(
        await request((api) =>
          api.downloadContractPdf(
            scope.organizationId,
            contract.id,
            file.versionNumber,
          ),
        ),
        templateFilename(file.filename, 'pdf'),
      ),
  })
  const reconciled = useRef(false)
  const status =
    query.error instanceof ApiError ? query.error.status : undefined
  useEffect(() => {
    if (!status) reconciled.current = false
    if (
      !reconciled.current &&
      (status === 401 || status === 403 || status === 404)
    ) {
      reconciled.current = true
      void reconcile()
    }
  }, [status, reconcile])
  if (query.error)
    return (
      <LoadFailure
        message={errorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    )
  if (!query.data || !query.isFetchedAfterMount || query.fetchStatus !== 'idle')
    return <p role="status">Loading document…</p>
  if (query.data.contractVersion !== contract.version)
    return (
      <LoadFailure
        message="This contract has changed. Reload it to view the latest document."
        onRetry={reload}
      />
    )
  const { document, file } = query.data
  return (
    <section
      aria-label="Agreement"
      className="min-w-0 rounded-xl border border-border bg-muted/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-xl border-b border-border bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">
            {document ? 'Agreement' : 'No agreement yet'}
          </h2>
          {document && <Badge>Version {document.versionNumber}</Badge>}
        </div>
        {edit && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => edit(contract, document?.content ?? null)}
          >
            {document ? 'Edit agreement' : 'Write agreement'}
          </Button>
        )}
      </div>
      {file && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-3 text-sm sm:px-5">
          <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
            <span className="text-muted-foreground">Original PDF: </span>
            {file.filename}
            {document && document.versionNumber !== file.versionNumber && (
              <span className="text-muted-foreground">
                {' '}
                (from version {file.versionNumber}, the text was edited later)
              </span>
            )}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={download.isPending}
            onClick={() => download.mutate(file)}
          >
            <Download size={14} />{' '}
            {download.isPending ? 'Downloading…' : 'Download PDF'}
          </Button>
          {download.error && (
            <p role="alert" className="basis-full text-destructive">
              {errorMessage(download.error)}
            </p>
          )}
        </div>
      )}
      <div className="px-2 py-3 sm:px-6 sm:py-6">
        {document ? (
          <AgreementEditor
            key={document.versionNumber}
            content={document.content}
          />
        ) : (
          <p className="px-1 text-sm text-muted-foreground">
            This contract contains tracking details only.
          </p>
        )}
      </div>
    </section>
  )
}
