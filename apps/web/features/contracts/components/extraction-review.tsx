'use client'
import { FieldError, fieldErrorProps } from '@/components/field-error'
import { badgeClass } from '@/components/ui/badge'
import { emptyClass } from '@/components/layout-classes'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

import { Check, ChevronDown, FileText, X } from 'lucide-react'
import type { Contract } from '@/lib/demo-data'
import { formatDate } from '@/lib/dates'
import type { Source, Suggestion } from '@/features/contracts/mock-analysis'
import { DatePicker } from '@/components/date-picker'

export function ExtractionReview({
  contract,
  suggestions,
  canEdit,
  values,
  onValue,
  onAccept,
  onDismiss,
  onSource,
}: {
  contract: Contract
  suggestions: Suggestion[]
  canEdit: boolean
  values: Record<string, string>
  onValue: (key: string, value: string) => void
  // The accepted value reflects any edits. The source still cites the document.
  onAccept: (suggestion: Suggestion) => void
  onDismiss: (key: string) => void
  onSource: (source: Source) => void
}) {
  if (!suggestions.length)
    return (
      <div className={`${emptyClass}`}>
        <strong>No suggestions to review</strong>
        <p>Review the contract details or open the source document.</p>
      </div>
    )
  const groups = [
    {
      title: 'Key details',
      description: 'Parties and important dates',
      items: suggestions.filter(
        (s) => s.key !== 'payment' && s.key !== 'renewal',
      ),
    },
    {
      title: 'Contractual terms',
      description: 'Review the clauses in context',
      items: suggestions.filter(
        (s) => s.key === 'payment' || s.key === 'renewal',
      ),
    },
  ]
  return (
    <div className="mt-5 space-y-6">
      {groups
        .filter((group) => group.items.length)
        .map((group) => (
          <section className="min-w-0 space-y-3" key={group.title}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 [&_h3]:text-sm [&_h3]:font-semibold [&_span]:text-xs [&_span]:text-muted-foreground">
              <h3>{group.title}</h3>
              <span>{group.description}</span>
            </div>
            {group.items.map((s) => {
              const value = values[s.key] ?? s.value
              const current = contract[s.key]
              const isDate = s.key === 'effective' || s.key === 'expiry'
              const long = s.key === 'payment' || s.key === 'renewal'
              const same =
                value.trim().toLocaleLowerCase() ===
                current.trim().toLocaleLowerCase()
              const invalid =
                (s.key === 'effective' &&
                  contract.expiry &&
                  value > contract.expiry) ||
                (s.key === 'expiry' &&
                  contract.effective &&
                  value < contract.effective)
              const dateError = invalid
                ? 'Expiry must not be earlier than the effective date.'
                : undefined
              const originallySame =
                s.value.trim().toLocaleLowerCase() ===
                current.trim().toLocaleLowerCase()
              const body = (
                <div
                  className={
                    '@min-[720px]/workspace:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]' +
                    ' ' +
                    'grid' +
                    ' ' +
                    'min-w-0' +
                    ' ' +
                    'gap-4'
                  }
                >
                  <div className="min-w-0 rounded-lg bg-muted/50 p-3.5 [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:whitespace-pre-wrap [&_p]:break-words">
                    <span className="text-xs font-semibold text-foreground mb-2 block">
                      Current value
                    </span>
                    <p>
                      {current
                        ? isDate
                          ? formatDate(current)
                          : current
                        : 'Not specified'}
                    </p>
                  </div>
                  <div className="review-suggested min-w-0 [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:whitespace-pre-wrap [&_p]:break-words">
                    <Label
                      className="text-xs font-semibold text-foreground mb-2 block"
                      htmlFor={`suggested-${s.key}`}
                    >
                      Suggested value
                    </Label>
                    {canEdit ? (
                      isDate ? (
                        <DatePicker
                          {...fieldErrorProps(`suggested-${s.key}`, dateError)}
                          id={`suggested-${s.key}`}
                          label={`Suggested ${s.label}`}
                          value={value}
                          onChange={(next) => onValue(s.key, next)}
                        />
                      ) : long ? (
                        <Textarea
                          id={`suggested-${s.key}`}
                          rows={3}
                          value={value}
                          onChange={(event) =>
                            onValue(s.key, event.target.value)
                          }
                        />
                      ) : (
                        <Input
                          id={`suggested-${s.key}`}
                          value={value}
                          onChange={(event) =>
                            onValue(s.key, event.target.value)
                          }
                        />
                      )
                    ) : (
                      <p>{isDate ? formatDate(value) : value}</p>
                    )}
                    <FieldError id={`suggested-${s.key}`} message={dateError} />
                  </div>
                </div>
              )
              const footer = (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <Button
                    variant="link"
                    size="default"
                    className="max-w-full text-xs"
                    type="button"
                    onClick={() => onSource(s.source)}
                  >
                    <FileText size={14} /> {s.source.label} · Page{' '}
                    {s.source.page}
                  </Button>
                  {canEdit && (
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        aria-label={`Dismiss ${s.label}`}
                        onClick={() => onDismiss(s.key)}
                      >
                        <X size={14} /> Dismiss
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        type="button"
                        aria-label={`Accept ${s.label}`}
                        onClick={() => onAccept({ ...s, value })}
                        disabled={same || !value.trim() || Boolean(invalid)}
                      >
                        <Check size={14} /> {same ? 'No change' : 'Accept'}
                      </Button>
                    </div>
                  )}
                </div>
              )
              if (originallySame)
                return (
                  <details
                    className={
                      'max-[520px]:[&_.button]:min-h-9' +
                      ' ' +
                      'group' +
                      ' ' +
                      'rounded-xl' +
                      ' ' +
                      'border' +
                      ' ' +
                      'border-border' +
                      ' ' +
                      'px-4' +
                      ' ' +
                      'py-3' +
                      ' ' +
                      'sm:px-5'
                    }
                    key={s.key}
                  >
                    <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                        <Check size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block text-sm font-semibold">
                          {s.label}
                        </strong>
                        <span className="block break-words text-xs text-muted-foreground">
                          {isDate ? formatDate(value) : value}
                        </span>
                      </span>
                      <Badge>
                        {same ? 'Matches current' : 'Edited suggestion'}
                      </Badge>
                      <ChevronDown
                        size={16}
                        className="text-muted-foreground transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <div className="mt-4">
                      {body}
                      {footer}
                    </div>
                  </details>
                )
              return (
                <article
                  className={
                    'max-[520px]:[&_.button]:min-h-9' +
                    ' ' +
                    'rounded-xl' +
                    ' ' +
                    'border' +
                    ' ' +
                    'border-border' +
                    ' ' +
                    'p-4' +
                    ' ' +
                    'sm:p-5'
                  }
                  key={s.key}
                >
                  <div className="mb-3 flex flex-wrap items-center gap-2 [&_strong]:text-sm [&_strong]:font-semibold">
                    <strong>{s.label}</strong>
                    <span
                      className={`${badgeClass} ${same ? 'bg-muted text-muted-foreground' : 'bg-accent text-primary'}`}
                    >
                      {same
                        ? 'Matches current'
                        : current
                          ? 'Different suggestion'
                          : 'New suggestion'}
                    </span>
                  </div>
                  {body}
                  {footer}
                </article>
              )
            })}
          </section>
        ))}
    </div>
  )
}
