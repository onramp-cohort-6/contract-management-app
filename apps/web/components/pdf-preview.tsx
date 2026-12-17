'use client'
import { useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { buttonVariants } from '@/components/ui/button'
import { getPdf } from '@/lib/demo-documents'
export function PdfPreview({
  documentKey,
  title,
}: {
  documentKey: string
  title: string
}) {
  return (
    <PdfDocument key={documentKey} documentKey={documentKey} title={title} />
  )
}

function PdfDocument({
  documentKey,
  title,
}: {
  documentKey: string
  title: string
}) {
  const [preview, setPreview] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'ready'; url: string }
  >({ status: 'loading' })
  useEffect(() => {
    let active = true
    let objectUrl: string | undefined
    getPdf(documentKey)
      .then((blob) => {
        if (!active) return
        if (!blob) {
          setPreview({ status: 'error' })
          return
        }
        objectUrl = URL.createObjectURL(
          new Blob([blob], { type: 'application/pdf' }),
        )
        setPreview({ status: 'ready', url: objectUrl })
      })
      .catch(() => {
        if (active) setPreview({ status: 'error' })
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [documentKey])
  if (preview.status === 'error')
    return (
      <p role="alert" className="p-4 text-sm text-muted-foreground">
        The original PDF is not available in this browser.
      </p>
    )
  return preview.status === 'ready' ? (
    <div className="space-y-2">
      <iframe
        title={title}
        src={preview.url}
        className="h-[min(70dvh,800px)] min-h-64 w-full rounded-lg border border-border"
      />
      <a
        className={buttonVariants({ variant: 'link' })}
        href={preview.url}
        target="_blank"
        rel="noreferrer"
      >
        Open PDF in a new tab
      </a>
    </div>
  ) : (
    <div role="status" aria-label="Opening PDF">
      <Skeleton
        aria-hidden="true"
        className="h-[min(70dvh,800px)] min-h-64 w-full rounded-lg"
      />
    </div>
  )
}
