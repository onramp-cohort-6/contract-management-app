import { FileUp } from 'lucide-react'
import { FieldError, fieldErrorProps } from '@/components/field-error'

export function PdfPicker({
  fileName,
  error,
  disabled = false,
  onChoose,
}: {
  fileName?: string
  error: string
  disabled?: boolean
  onChoose: (file?: File) => void
}) {
  return (
    <div
      className="rounded-xl border border-dashed border-border bg-muted/40 px-5 py-6 text-center text-[13px] text-muted-foreground [overflow-wrap:anywhere] [&_input]:mx-auto [&_input]:mt-3 [&_input]:max-w-sm"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!disabled) onChoose(e.dataTransfer.files[0])
      }}
    >
      <FileUp size={24} className="mx-auto mb-2 text-primary" />
      <strong className="text-primary">Choose a PDF</strong> or drag and drop
      <p className="mt-1">{fileName || 'PDF up to 20 MB'}</p>
      <input
        type="file"
        {...fieldErrorProps('contract-file', error)}
        id="contract-file"
        disabled={disabled}
        className="h-auto min-h-10 w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-foreground transition-colors aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/15 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:font-medium file:text-primary mx-auto mt-3 max-w-sm"
        accept="application/pdf,.pdf"
        aria-label="Choose PDF document"
        onChange={(e) => {
          const file = e.target.files?.[0]
          // Let the same file be chosen again after an error.
          e.target.value = ''
          onChoose(file)
        }}
      />
      <FieldError id="contract-file" message={error} />
    </div>
  )
}
