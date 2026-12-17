import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PdfPreview } from '@/components/pdf-preview'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import type { Contract } from '@/lib/demo-data'
import { documentPages } from '@/features/contracts/document-pages'

export function ContractDocument({
  contract,
  page,
  zoom,
  onPageChange,
  onZoomChange,
  onDownload,
}: {
  contract: Contract
  page: number
  zoom: number
  onPageChange: (page: number) => void
  onZoomChange: (zoom: number) => void
  onDownload: () => void
}) {
  const pages = documentPages(contract.text)
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Document viewer</CardTitle>
          <CardDescription>
            {contract.fileName || 'Contract text'} ·{' '}
            {contract.documentKey
              ? 'Original PDF and available text'
              : 'Demo text preview'}
          </CardDescription>
        </div>
        <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= 75 || !contract.text}
            onClick={() => onZoomChange(zoom - 25)}
          >
            −
          </Button>
          <span className="min-w-12 text-center text-xs font-medium tabular-nums">
            {zoom}%
          </span>
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= 150 || !contract.text}
            onClick={() => onZoomChange(zoom + 25)}
          >
            +
          </Button>
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={!contract.documentKey && !contract.text.trim()}
            onClick={onDownload}
          >
            <Download size={13} /> Download
          </Button>
        </div>
      </CardHeader>
      <div className="min-w-0 border-y border-border bg-muted p-4 sm:p-8">
        {contract.documentKey && (
          <div className="mb-4">
            <PdfPreview
              documentKey={contract.documentKey}
              title={contract.title}
            />
          </div>
        )}
        <div
          className="mx-auto min-h-80 max-w-[720px] rounded-sm border border-border bg-white px-5 py-8 font-[Georgia,serif] leading-[1.85] whitespace-pre-wrap text-slate-700 shadow-sm [overflow-wrap:anywhere] sm:px-12 sm:py-12"
          style={{ fontSize: (13 * zoom) / 100 }}
        >
          {pages[page - 1] ||
            'No document text is available. The original PDF may be available above. Paste document text to enable analysis and source references.'}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3.5 text-xs text-muted-foreground">
        <span>
          Page {page} of {pages.length}
        </span>
        <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label="Previous document page"
            onClick={() => onPageChange(page - 1)}
            disabled={page === 1}
          >
            <ChevronLeft size={14} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label="Next document page"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pages.length}
          >
            <ChevronRight size={14} />
          </Button>
        </div>
      </div>
    </Card>
  )
}
