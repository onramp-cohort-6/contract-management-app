import { FieldError, fieldErrorProps } from '@/components/field-error'
import { calloutClass, fieldClass } from '@/components/layout-classes'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { FileUp, Sparkles } from 'lucide-react'

export type DocumentMethod = 'upload' | 'paste' | 'manual'

export function ContractDocumentStep({
  method,
  changeMethod,
  fileName,
  error,
  chooseFile,
  text,
  onTextChange,
  onUseSample,
}: {
  method: DocumentMethod
  changeMethod: (method: DocumentMethod) => void
  fileName?: string
  error: string
  chooseFile: (file?: File) => void
  text: string
  onTextChange: (text: string) => void
  onUseSample: () => void
}) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">
          How would you like to add the agreement?
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          The original document stays separate from the details used for
          tracking.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {(['upload', 'paste', 'manual'] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            aria-pressed={method === mode}
            onClick={() => changeMethod(mode)}
            className={`rounded-lg border p-3 text-left text-sm font-semibold transition-colors ${method === mode ? 'border-primary bg-accent text-primary' : 'border-border hover:bg-muted'}`}
          >
            {mode === 'upload'
              ? 'Upload PDF'
              : mode === 'paste'
                ? 'Paste text'
                : 'Manual entry'}
          </button>
        ))}
      </div>
      {method === 'upload' && (
        <>
          <div
            className="rounded-xl border border-dashed border-border bg-muted/40 px-5 py-6 text-center text-[13px] text-muted-foreground [overflow-wrap:anywhere] [&_input]:mx-auto [&_input]:mt-3 [&_input]:max-w-sm"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              chooseFile(e.dataTransfer.files[0])
            }}
          >
            <FileUp size={24} className="mx-auto mb-2 text-primary" />
            <strong className="text-primary">Choose a PDF</strong> or drag and
            drop
            <p className="mt-1">{fileName || 'PDF up to 20 MB'}</p>
            <input
              type="file"
              {...fieldErrorProps('contract-file', error)}
              id="contract-file"
              className="h-auto min-h-10 w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground transition-colors aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/15 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:font-medium file:text-primary mx-auto mt-3 max-w-sm"
              accept="application/pdf,.pdf"
              aria-label="Choose PDF document"
              onChange={(e) => chooseFile(e.target.files?.[0])}
            />
            <FieldError id="contract-file" message={error} />
          </div>
          <p className={`${calloutClass}`}>
            <Sparkles size={16} />
            Use sample files only. PDF files are stored locally for viewing and
            download. This prototype cannot extract text from arbitrary PDFs
            yet. Paste the document text below to try simulated extraction, or
            enter the details manually in the next step.
          </p>
        </>
      )}
      {method !== 'manual' && (
        <div className={`${fieldClass}`}>
          <Label htmlFor="contract-source-text">
            {method === 'upload' ? 'Document text (optional)' : 'Contract text'}
          </Label>
          <Textarea
            className="min-h-[150px]"
            {...fieldErrorProps(
              'contract-source-text',
              method === 'paste' ? error : undefined,
            )}
            id="contract-source-text"
            aria-label="Contract text"
            value={text}
            onChange={(event) => onTextChange(event.target.value)}
            placeholder="Paste the actual agreement text here..."
          />
          <FieldError
            id="contract-source-text"
            message={method === 'paste' ? error : undefined}
          />
          <Button
            type="button"
            variant="link"
            size="default"
            className="self-start"
            onClick={onUseSample}
          >
            Try a sample agreement
          </Button>
          <small>
            Demo extraction recognizes explicit fields such as Counterparty and
            Expiry date (YYYY-MM-DD). No external AI service is called.
          </small>
        </div>
      )}
      {method === 'manual' && (
        <p className={`${calloutClass}`}>
          Create a metadata-only record. Document analysis will be unavailable
          until you attach a document with text.
        </p>
      )}
    </div>
  )
}
