'use client'
import { FieldError, fieldErrorProps } from '@/components/field-error'
import { badgeClass } from '@/components/ui/badge'
import { fieldClass } from '@/components/layout-classes'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { CalendarDays, ChevronDown, Search, Tags, X } from 'lucide-react'
import { PactlySelect } from '@/components/pactly-select'
import { DatePicker } from '@/components/date-picker'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { formatDate } from '@/lib/dates'
import { CONTRACT_SEARCH_LIMIT, CONTRACT_TAG_LIMIT } from '@pactly/contracts'
import {
  STATUSES,
  type ContractQuery,
  type SortField,
} from '@/features/contracts/contract-query'
export function ContractFilters({
  query,
  account = false,
  filterError,
  tags,
  onChange,
  onClear,
  onSort,
}: {
  query: ContractQuery
  account?: boolean
  filterError?: { field: PropertyKey | undefined; message: string }
  tags: string[]
  onChange: (patch: Partial<ContractQuery>, replace?: boolean) => void
  onClear: () => void
  onSort: (field: SortField) => void
}) {
  const [dateOpen, setDateOpen] = useState(false)
  const [range, setRange] = useState({ from: '', to: '' })
  const [tagSearch, setTagSearch] = useState('')
  const invalidRange = Boolean(range.from && range.to && range.from > range.to)
  const rangeError = invalidRange
    ? 'End date cannot be before start date.'
    : undefined
  const dateLabel =
    query.from && query.to
      ? `${formatDate(query.from)} – ${formatDate(query.to)}`
      : query.from
        ? `From ${formatDate(query.from)}`
        : query.to
          ? `Until ${formatDate(query.to)}`
          : 'Expiry date'
  const searchError =
    filterError?.field === 'search' ? filterError.message : undefined
  const tagError =
    filterError?.field === 'tag' ? filterError.message : undefined
  const dateError =
    filterError?.field === 'expiryFrom' || filterError?.field === 'expiryTo'
      ? filterError.message
      : undefined
  const options = [...new Set([...tags, ...query.tags])].sort()
  return (
    <>
      {filterError && !searchError && !tagError && !dateError && (
        <p role="alert" className="px-(--space-panel) text-xs text-destructive">
          {filterError.message}
        </p>
      )}
      <div className="filters flex min-w-0 flex-wrap items-center gap-2.5 px-(--space-panel) pt-3 pb-[18px] [&_[data-slot=select-trigger]]:min-w-[110px] [&_[data-slot=select-trigger]]:flex-[0_1_auto] @max-[760px]/workspace:[&_[data-slot=select-trigger]]:flex-[1_1_125px]">
        <div className="min-w-0 flex-1 basis-60">
          <div className="relative min-w-0 [&_svg]:pointer-events-none [&_svg]:absolute [&_svg]:top-1/2 [&_svg]:left-3 [&_svg]:-translate-y-1/2 [&_svg]:text-muted-foreground [&_input]:pl-9!">
            <Search size={16} />
            <Input
              {...fieldErrorProps('contract-search', searchError)}
              aria-label="Search contracts"
              aria-description={
                account
                  ? `Up to ${CONTRACT_SEARCH_LIMIT} characters`
                  : undefined
              }
              placeholder="Search contracts or counterparties..."
              value={query.search}
              onChange={(e) => onChange({ search: e.target.value }, true)}
            />
          </div>
          <FieldError id="contract-search" message={searchError} />
        </div>
        <PactlySelect
          aria-label="Filter status"
          value={query.status}
          items={STATUSES.map((status) => ({
            value: status,
            label: status === 'All' ? 'All statuses' : status,
          }))}
          onValueChange={(status) => onChange({ status })}
        />
        <div className="min-w-0 max-w-full">
          <Popover
            onOpenChange={(open) => {
              if (!open) setTagSearch('')
            }}
          >
            <PopoverTrigger
              type="button"
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'max-w-full font-medium aria-invalid:border-destructive aria-invalid:hover:border-destructive',
              )}
              {...fieldErrorProps('tagError', tagError)}
              aria-label="Filter by tags"
            >
              <Tags size={15} />
              <span>
                {query.tags.length
                  ? `${query.tags.length} selected`
                  : 'All tags'}
              </span>
              <ChevronDown size={14} />
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="max-w-[calc(100vw-24px)]"
              aria-label="Select tags"
            >
              <div className={`${fieldClass}`}>
                <Label htmlFor="tag-search">Find tags</Label>
                <Input
                  id="tag-search"
                  value={tagSearch}
                  onChange={(e) => setTagSearch(e.target.value)}
                  placeholder="Search tags..."
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Matches any selected tag.
                {account && ` Select up to ${CONTRACT_TAG_LIMIT} tags.`}
              </p>
              <div className="max-h-56 space-y-1 overflow-y-auto overscroll-contain">
                {options
                  .filter((tag) =>
                    tag.toLowerCase().includes(tagSearch.toLowerCase()),
                  )
                  .map((tag) => (
                    <label
                      key={tag}
                      className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-muted"
                    >
                      <Checkbox
                        checked={query.tags.includes(tag)}
                        disabled={
                          account &&
                          query.tags.length >= CONTRACT_TAG_LIMIT &&
                          !query.tags.includes(tag)
                        }
                        onCheckedChange={(checked) =>
                          onChange({
                            tags: checked
                              ? [...query.tags, tag]
                              : query.tags.filter((t) => t !== tag),
                          })
                        }
                      />
                      <span className="min-w-0 flex-1 break-words">{tag}</span>
                    </label>
                  ))}
                {!options.some((tag) =>
                  tag.toLowerCase().includes(tagSearch.toLowerCase()),
                ) && (
                  <p className="p-2 text-xs text-muted-foreground">
                    No tags found.
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onChange({ tags: [] })}
              >
                Clear tags
              </Button>
            </PopoverContent>
          </Popover>
          <FieldError id="tagError" message={tagError} />
        </div>
        <div className="min-w-0 max-w-full">
          <Popover
            open={dateOpen}
            onOpenChange={(open) => {
              if (open) setRange({ from: query.from, to: query.to })
              setDateOpen(open)
            }}
          >
            <PopoverTrigger
              type="button"
              {...fieldErrorProps('dateError', dateError)}
              aria-label="Filter expiry date range"
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'max-w-full font-medium aria-invalid:border-destructive aria-invalid:hover:border-destructive',
              )}
            >
              <CalendarDays size={15} />
              <span className="min-w-0 whitespace-normal text-left">
                {dateLabel}
              </span>
              <ChevronDown size={14} />
            </PopoverTrigger>
            <PopoverContent
              align="start"
              aria-label="Expiry date range"
              className="w-[min(320px,calc(100vw-24px))]"
            >
              <div>
                <strong>Expiry date range</strong>
                <p className="mt-1 text-xs text-muted-foreground">
                  Choose a start date, end date, or both.
                </p>
              </div>
              <div className={`${fieldClass}`}>
                <Label htmlFor="expiry-from">From</Label>
                <DatePicker
                  id="expiry-from"
                  label="Expiry from"
                  value={range.from}
                  onChange={(from) => setRange((r) => ({ ...r, from }))}
                />
              </div>
              <div className={`${fieldClass}`}>
                <Label htmlFor="expiry-to">To</Label>
                <DatePicker
                  {...fieldErrorProps('expiry-to', rangeError)}
                  id="expiry-to"
                  label="Expiry to"
                  value={range.to}
                  onChange={(to) => setRange((r) => ({ ...r, to }))}
                />
                <FieldError id="expiry-to" message={rangeError} />
              </div>

              <div className="button-row flex min-w-0 flex-wrap items-center gap-2 justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onChange({ from: '', to: '' })
                    setDateOpen(false)
                  }}
                >
                  Clear
                </Button>
                <Button
                  type="button"
                  disabled={invalidRange}
                  variant="default"
                  size="sm"
                  onClick={() => {
                    onChange(range)
                    setDateOpen(false)
                  }}
                >
                  Apply range
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          <FieldError id="dateError" message={dateError} />
        </div>
        <Button variant="link" size="default" type="button" onClick={onClear}>
          Clear filters
        </Button>
        {/* Table headers are visually hidden in the existing responsive card layout. */}
        <div className="hidden @max-[1080px]/workspace:flex @max-[1080px]/workspace:flex-wrap w-full items-center gap-2">
          <span className="shrink-0 text-xs text-muted-foreground">
            Sort by
          </span>
          <PactlySelect
            aria-label="Sort contracts"
            value={query.sort}
            items={[
              { value: 'updated', label: 'Updated' },
              { value: 'title', label: 'Contract title' },
              { value: 'expiryDate', label: 'Expiry date' },
            ]}
            onValueChange={onSort}
          />
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label="Reverse sort direction"
            onClick={() =>
              onChange({
                direction: query.direction === 'asc' ? 'desc' : 'asc',
              })
            }
          >
            {query.direction === 'asc' ? 'Ascending ↑' : 'Descending ↓'}
          </Button>
        </div>
      </div>
      {!!query.tags.length && (
        <div className="flex flex-wrap items-center gap-2 px-[var(--space-panel)] pb-4 text-xs text-muted-foreground">
          <span>Tags (any):</span>
          {query.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`${badgeClass} hover:bg-accent`}
              aria-label={`Remove tag ${tag}`}
              onClick={() =>
                onChange({ tags: query.tags.filter((t) => t !== tag) })
              }
            >
              {tag}
              <X size={12} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}
