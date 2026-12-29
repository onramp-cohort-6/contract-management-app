'use client'
import Link from 'next/link'
import type { ReactNode } from 'react'
import {
  accountContractsTableClass,
  contractsTableClass,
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
import {
  TableHead,
  Table,
  TableHeader,
  TableRow,
  TableBody,
  TableCell,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge as UIBadge } from '@/components/ui/badge'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
} from 'lucide-react'
import { Badge } from '@/components/badge'
import { RowActions } from '@/components/row-actions'
import { formatDate } from '@/lib/dates'
import type { Contract, Processing } from '@/lib/demo-models'
import {
  PAGE_SIZE,
  type ContractQuery,
  type SortField,
} from '@/features/contracts/contract-query'
import { ContractFilters } from '@/features/contracts/components/contract-filters'
import { contractHref } from '../contract-routes'
import { accountTagSelection } from '../account-contracts'
type ContractRow = Pick<
  Contract,
  'id' | 'title' | 'counterparty' | 'status' | 'expiry' | 'tags' | 'updated'
> & { processing?: Processing }

// Shows one page of rows that the caller has already filtered and sorted.
export function ContractLibraryView<Row extends ContractRow>({
  rows,
  total,
  libraryEmpty,
  libraryCount,
  tags,
  query,
  organizationId,
  message,
  filterError,
  unavailable = false,
  loading = false,
  onChange,
  onClear,
  onAdd,
  onOpen,
  onEdit,
  onDownload,
  onDelete,
}: {
  rows: Row[]
  total: number
  libraryEmpty: boolean
  libraryCount?: number
  tags: string[]
  query: ContractQuery
  organizationId?: string
  message?: ReactNode
  filterError?: { field: PropertyKey | undefined; message: string }
  // The rows could not be loaded, which differs from having none.
  unavailable?: boolean
  loading?: boolean
  onChange: (patch: Partial<ContractQuery>, replace?: boolean) => void
  onClear: () => void
  // Omit an action to hide it.
  onAdd?: () => void
  onOpen: (id: string) => void
  onEdit?: (contract: Row) => void
  // Omitting this also hides the processing column.
  onDownload?: (contract: Row) => void
  onDelete?: (contract: Row) => void
}) {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE)),
    page = Math.min(query.page, totalPages)
  const sort = (field: SortField) =>
    onChange({
      sort: field,
      direction:
        query.sort === field
          ? query.direction === 'asc'
            ? 'desc'
            : 'asc'
          : field === 'updated'
            ? 'desc'
            : 'asc',
    })
  const heading = (field: SortField, label: string) => {
    const active = query.sort === field,
      Icon = active
        ? query.direction === 'asc'
          ? ArrowUp
          : ArrowDown
        : ArrowUpDown
    return (
      <TableHead
        scope="col"
        role="columnheader"
        aria-sort={
          active
            ? query.direction === 'asc'
              ? 'ascending'
              : 'descending'
            : 'none'
        }
      >
        <button
          type="button"
          className={`inline-flex items-center gap-1 text-left leading-snug hover:text-primary @max-[1080px]/workspace:hidden ${active ? 'text-primary' : ''}`}
          onClick={() => sort(field)}
        >
          {label}
          <Icon size={12} aria-hidden="true" />
        </button>
        <span className="hidden @max-[1080px]/workspace:inline">{label}</span>
      </TableHead>
    )
  }
  return (
    <>
      <div className={`${pageHeadingClass}`}>
        <div>
          <h1>Contracts</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            Your contract library, all in one place.
            {libraryCount !== undefined && ` · ${libraryCount} contracts`}
          </p>
        </div>
        {onAdd && (
          <Button
            variant="default"
            size="default"
            type="button"
            onClick={onAdd}
          >
            <Plus size={16} /> Add contract
          </Button>
        )}
      </div>
      {message}
      <Card>
        <CardHeader className="pb-1">
          <div>
            <CardTitle>All contracts</CardTitle>
            <CardDescription>
              Find agreements and track their status, terms and deadlines.
            </CardDescription>
          </div>
        </CardHeader>
        <ContractFilters
          query={
            organizationId
              ? { ...query, tags: accountTagSelection(query.tags, tags) }
              : query
          }
          account={Boolean(organizationId)}
          filterError={filterError}
          tags={tags}
          onChange={onChange}
          onClear={onClear}
          onSort={sort}
        />
        <div
          className={`${tableWrapClass} ${onDownload ? contractsTableClass : accountContractsTableClass}`}
          aria-busy={loading}
        >
          <Table role="table" aria-label="Contracts">
            <TableHeader role="rowgroup">
              <TableRow role="row">
                {heading('title', 'Contract title')}
                <TableHead scope="col" role="columnheader">
                  Counterparty
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Status
                </TableHead>
                {heading('expiryDate', 'Expiry date')}
                <TableHead scope="col" role="columnheader">
                  Tags
                </TableHead>
                {onDownload && (
                  <TableHead scope="col" role="columnheader">
                    Processing
                  </TableHead>
                )}
                {heading('updated', 'Updated')}
                <TableHead scope="col" role="columnheader">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {!loading &&
                !unavailable &&
                rows.map((c) => (
                  <TableRow key={c.id} role="row">
                    <TableCell role="cell">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
                          <FileText size={15} />
                        </span>
                        <Link
                          href={contractHref({
                            id: c.id,
                            query,
                            organizationId,
                          })}
                          className="table-link min-w-0 text-left text-[13px] leading-snug font-semibold text-foreground underline-offset-3 [overflow-wrap:anywhere] hover:text-primary hover:underline"
                        >
                          {c.title}
                        </Link>
                      </div>
                    </TableCell>
                    <TableCell role="cell">{c.counterparty}</TableCell>
                    <TableCell role="cell">
                      <Badge value={c.status} />
                    </TableCell>
                    <TableCell role="cell">
                      {c.expiry ? formatDate(c.expiry) : '—'}
                    </TableCell>
                    <TableCell role="cell">
                      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 [&_.badge]:min-w-0 [&_.tag-count]:flex-none">
                        {[...new Set(c.tags)].map((tag) => (
                          <UIBadge key={tag}>{tag}</UIBadge>
                        ))}
                        {!c.tags.length && (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </div>
                    </TableCell>
                    {onDownload && (
                      <TableCell role="cell">
                        {c.processing && <Badge value={c.processing} />}
                      </TableCell>
                    )}
                    <TableCell role="cell">{formatDate(c.updated)}</TableCell>
                    <TableCell role="cell">
                      <RowActions
                        label={`Actions for ${c.title}`}
                        actions={[
                          {
                            label: 'View contract',
                            onClick: () => onOpen(c.id),
                          },
                          ...(onEdit
                            ? [
                                {
                                  label: 'Edit contract',
                                  onClick: () => onEdit(c),
                                },
                              ]
                            : []),
                          ...(onDownload
                            ? [
                                {
                                  label: 'Download',
                                  onClick: () => onDownload(c),
                                },
                              ]
                            : []),
                          ...(onDelete
                            ? [
                                {
                                  label: 'Delete contract',
                                  destructive: true,
                                  onClick: () => onDelete(c),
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
          {loading && (
            <p role="status" className={emptyClass}>
              Loading contracts…
            </p>
          )}
          {!loading && !rows.length && !unavailable && (
            <div className={`${emptyClass}`}>
              <FileText size={24} />
              <strong>
                {libraryEmpty
                  ? 'Your contract library is empty'
                  : 'No matching contracts'}
              </strong>
              <p>
                {!libraryEmpty
                  ? 'Try adjusting your search or filters.'
                  : onAdd
                    ? 'Add your first contract to get started.'
                    : 'Contracts added by your team will appear here.'}
              </p>
              {onAdd && libraryEmpty && (
                <Button
                  variant="default"
                  size="default"
                  type="button"
                  onClick={onAdd}
                >
                  <Plus size={14} /> Add contract
                </Button>
              )}
            </div>
          )}
        </div>
        {!loading && !unavailable && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3.5 text-xs text-muted-foreground">
            <span>
              Showing {total ? (page - 1) * PAGE_SIZE + 1 : 0}–
              {Math.min(page * PAGE_SIZE, total)} of {total} contracts
            </span>
            <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                type="button"
                aria-label="Previous page"
                disabled={page === 1}
                onClick={() => onChange({ page: page - 1 })}
              >
                <ChevronLeft size={14} />
              </Button>
              <span>
                Page {page} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                type="button"
                aria-label="Next page"
                disabled={page >= totalPages}
                onClick={() => onChange({ page: page + 1 })}
              >
                <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  )
}
