import { calloutClass } from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import type { analyze, Source, Suggestion } from '../mock-analysis'
import type { ContractDetailPatch } from '../contract-save'
import type { Contract } from '@/lib/demo-models'
import { useState, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { Badge as UIBadge } from '@/components/ui/badge'
import { ExtractionReview } from './extraction-review'
import { validDate } from '../contract-query'
import { formatDate, daysUntil } from '@/lib/demo-data'

export function ContractOverview({
  contract: c,
  analysis,
  canEdit,
  ready,
  waiting,
  viewSource,
  onUpdate,
}: {
  contract: Contract
  analysis: ReturnType<typeof analyze>
  canEdit: boolean
  ready: boolean
  waiting: ReactNode
  viewSource: (source: Source) => void
  onUpdate: (patch: ContractDetailPatch) => boolean
}) {
  const [dismissed, setDismissed] = useState<string[]>([])
  const [values, setValues] = useState<Record<string, string>>({})
  const days = daysUntil(c.expiry)
  const apply = (s: Suggestion) => {
    const value = s.value.trim()
    if (!canEdit || !value) return
    if ((s.key === 'effective' || s.key === 'expiry') && !validDate(value))
      return
    if (
      (s.key === 'effective' && c.expiry && value > c.expiry) ||
      (s.key === 'expiry' && c.effective && value < c.effective)
    )
      return
    if (onUpdate({ [s.key]: value })) setDismissed((v) => [...v, s.key])
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5">
      <Card className="details-panel">
        <CardHeader>
          <div>
            <CardTitle>Contract details</CardTitle>
            <CardDescription>
              Key information about this agreement.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-6 @min-[900px]/workspace:grid-cols-4 @max-[460px]/workspace:gap-x-3.5">
            {[
              ['Counterparty', c.counterparty],
              ['Status', c.status],
              ['Effective date', formatDate(c.effective)],
              ['Expiry date', formatDate(c.expiry)],
              [
                'Time remaining',
                days !== null && days >= 0 ? `${days} days` : '—',
              ],
              [
                'Contract value',
                c.value ? `${c.currency} ${c.value}` : 'Not specified',
              ],
              ['Payment terms', c.payment || 'Not specified'],
              ['Renewal', c.renewal || 'Not specified'],
            ].map(([label, value]) => (
              <div
                className="min-w-0 border-b border-border/70 py-3.5"
                key={label}
              >
                <dt className="mb-1 text-xs font-medium text-muted-foreground">
                  {label}
                </dt>
                <dd className="text-sm font-medium leading-relaxed [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-4">
            <div className="mb-1 text-xs font-medium text-muted-foreground">
              Tags
            </div>
            <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
              {c.tags.map((t) => (
                <UIBadge key={t}>{t}</UIBadge>
              ))}
              {!c.tags.length && (
                <span className="text-xs text-muted-foreground">
                  No tags added
                </span>
              )}
            </div>
          </div>
          <div className="mt-4">
            <div className="mb-1 text-xs font-medium text-muted-foreground">
              Internal notes
            </div>
            <div className="rounded-lg bg-muted/65 p-3.5 text-[13px] leading-relaxed whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
              {c.notes || 'No internal notes added.'}
            </div>
          </div>
        </CardContent>
      </Card>
      <Card className="extraction-panel">
        <CardHeader>
          <div>
            <CardTitle>AI-extracted information</CardTitle>
            <CardDescription>
              Review suggestions before applying them.
            </CardDescription>
          </div>
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
            <Sparkles size={17} />
          </span>
        </CardHeader>
        <CardContent>
          <div className={`${calloutClass}`}>
            <Sparkles size={15} />
            Suggestions never overwrite your contract details without your
            review.
          </div>
          {!ready ? (
            waiting
          ) : (
            <ExtractionReview
              contract={c}
              suggestions={analysis.suggestions.filter(
                (s) => !dismissed.includes(s.key),
              )}
              canEdit={canEdit}
              values={values}
              onValue={(key, value) =>
                setValues((v) => ({ ...v, [key]: value }))
              }
              onAccept={apply}
              onDismiss={(key) => setDismissed((v) => [...v, key])}
              onSource={viewSource}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
