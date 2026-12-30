'use client'

import { ArrowLeft } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { ContractRecord, RichText } from '@pactly/contracts'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api-client'
import type { AccountRequest } from '@/features/auth/session-client'
import { documentOptions, type ContractScope } from '../account-queries'

// Shows the contract's agreement above its details while editing.
export function AccountDocumentCard({
  contract,
  scope,
  request,
  changed,
  disabled,
  onOpen,
}: {
  contract: ContractRecord
  scope: ContractScope
  request: AccountRequest
  changed: boolean
  disabled: boolean
  onOpen: (saved: RichText | null) => void
}) {
  const query = useQuery(documentOptions(scope, request, contract.id))
  const loading = query.isFetching || !query.isFetchedAfterMount
  const current =
    !loading && !query.error && query.data?.contractVersion === contract.version
      ? query.data
      : undefined
  const saved = current?.document
  let title = 'Agreement'
  let description = 'Loading the agreement…'
  if (changed) {
    description = 'Your agreement changes are saved with the contract details.'
  } else if (current) {
    title = saved ? `Agreement · Version ${saved.versionNumber}` : title
    description = saved
      ? 'Open the document to read or edit the agreement text.'
      : 'No agreement yet. Open the document to upload a PDF or write the text.'
  } else if (!loading) {
    description = query.error
      ? errorMessage(query.error)
      : 'This contract changed since you opened it. Close and reopen it to edit the agreement.'
  }
  return (
    <section
      aria-label="Document"
      className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 p-4"
    >
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold">{title}</h3>
        <p
          role="status"
          className="mt-1 text-xs leading-relaxed text-muted-foreground"
        >
          {description}
        </p>
      </div>
      {query.error && !loading && !changed ? (
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => void query.refetch()}
        >
          Try again
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || (!changed && !current)}
          onClick={() => onOpen(saved?.content ?? null)}
        >
          <ArrowLeft size={14} /> Document
        </Button>
      )}
    </section>
  )
}
