'use client'
import {
  templatesTableClass,
  pageHeadingClass,
  tableWrapClass,
  emptyClass,
} from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import type { ReactNode } from 'react'
import { FileText, GitCompare, Plus, Search } from 'lucide-react'
import { RowActions } from '@/components/row-actions'
import { formatDate } from '@/lib/dates'
import type { Template } from '@/lib/demo-models'

// Account rows omit `text` because the list API does not return content.
type TemplateRow = Omit<Template, 'text'> & { text?: string }

export function TemplatesPage<T extends TemplateRow>({
  message,
  templates,
  canEdit,
  owner,
  search,
  onSearch,
  onAdd,
  onView,
  onEdit,
  onCompare,
  onDownload,
  onDelete,
}: {
  message?: ReactNode
  templates: T[]
  canEdit: boolean
  owner: boolean
  search: string
  onSearch: (s: string) => void
  onAdd: () => void
  onView: (t: T) => void
  onEdit: (t: T) => void
  // Omitted where comparison is unavailable.
  onCompare?: (t: T) => void
  onDownload: (t: T) => void
  onDelete: (t: T) => void
}) {
  const visible = templates.filter((t) =>
    `${t.name} ${t.description}`.toLowerCase().includes(search.toLowerCase()),
  )
  return (
    <>
      <div className={`${pageHeadingClass}`}>
        <div>
          <h1>Templates</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            Approved reference agreements for reviewing incoming contracts.
          </p>
        </div>
        {canEdit && (
          <Button
            variant="default"
            size="default"
            type="button"
            onClick={onAdd}
          >
            <Plus size={16} /> Add template
          </Button>
        )}
      </div>
      {message}
      <div className="mb-5 flex flex-wrap items-start gap-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
          <GitCompare size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">
            {onCompare
              ? 'Compare against your standard terms'
              : 'Keep your standard terms in one place'}
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {onCompare
              ? 'Upload an approved agreement here, then choose it in a contract’s Comparison tab or use “Compare with contract” below. Pactly compares the available text to flag differences. Templates are reference documents, not new contract records. No download or re-upload is required.'
              : 'Store approved agreements here as PDFs or text. Templates are reference documents, not new contract records. Comparison with contracts is not available in account workspaces yet.'}
          </p>
        </div>
      </div>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Template library</CardTitle>
            <CardDescription>
              Maintain reference documents and download the original files when
              available.
            </CardDescription>
          </div>
        </CardHeader>
        <div className="filters flex min-w-0 flex-wrap items-center gap-2.5 px-(--space-panel) pt-3 pb-[18px] [&_[data-slot=select-trigger]]:min-w-[110px] [&_[data-slot=select-trigger]]:flex-[0_1_auto] @max-[760px]/workspace:[&_[data-slot=select-trigger]]:flex-[1_1_125px]">
          <div className="relative min-w-0 flex-1 basis-60 [&_svg]:pointer-events-none [&_svg]:absolute [&_svg]:top-1/2 [&_svg]:left-3 [&_svg]:-translate-y-1/2 [&_svg]:text-muted-foreground [&_input]:pl-9!">
            <Search size={15} />
            <Input
              aria-label="Search templates"
              placeholder="Search templates..."
              value={search}
              onChange={(e) => onSearch(e.target.value)}
            />
          </div>
        </div>
        <div className={`${tableWrapClass} ${templatesTableClass}`}>
          <Table role="table" aria-label="Templates">
            <TableHeader role="rowgroup">
              <TableRow role="row">
                <TableHead scope="col" role="columnheader">
                  Template name
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Description
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Last updated
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {visible.map((t) => (
                <TableRow key={t.id} role="row">
                  <TableCell role="cell">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
                        <FileText size={15} />
                      </span>
                      <div className="min-w-0">
                        <button
                          type="button"
                          className="table-link min-w-0 text-left text-[13px] leading-snug font-semibold text-foreground underline-offset-3 [overflow-wrap:anywhere] hover:text-primary hover:underline"
                          title={t.name}
                          onClick={() => onView(t)}
                        >
                          {t.name}
                        </button>
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          {t.documentKey ? 'PDF document' : 'Reference text'}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell role="cell">{t.description || '—'}</TableCell>
                  <TableCell role="cell">{formatDate(t.updated)}</TableCell>
                  <TableCell role="cell">
                    <RowActions
                      label={`Actions for ${t.name}`}
                      actions={[
                        { label: 'View template', onClick: () => onView(t) },
                        {
                          label: t.documentKey
                            ? 'Download PDF'
                            : 'Download text',
                          onClick: () => onDownload(t),
                          disabled: !t.documentKey && t.text?.trim() === '',
                        },
                        ...(canEdit
                          ? [
                              {
                                label: 'Edit template',
                                onClick: () => onEdit(t),
                              },
                            ]
                          : []),
                        ...(canEdit && onCompare
                          ? [
                              {
                                label: 'Compare with contract',
                                onClick: () => onCompare(t),
                                disabled: !t.text?.trim(),
                              },
                            ]
                          : []),
                        ...(owner
                          ? [
                              {
                                label: 'Delete template',
                                onClick: () => onDelete(t),
                                destructive: true,
                              },
                            ]
                          : []),
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!visible.length && (
            <div className={`${emptyClass}`}>
              <strong>
                {templates.length
                  ? 'No matching templates'
                  : 'No templates yet'}
              </strong>
              <p>
                {templates.length
                  ? 'Try a different search.'
                  : canEdit
                    ? onCompare
                      ? 'Add a template to compare your standard terms.'
                      : 'Add a template to store your standard terms.'
                    : 'Templates added to this workspace will appear here.'}
              </p>
            </div>
          )}
        </div>
      </Card>
    </>
  )
}
