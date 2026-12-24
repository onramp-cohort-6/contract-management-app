import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import { Badge as UIBadge } from '@/components/ui/badge'
import { formatDate, daysUntil } from '@/lib/demo-data'
import type { ContractMetadata } from '@/lib/demo-models'

export function ContractDetailsCard({
  contract: c,
  days = daysUntil(c.expiry),
}: {
  contract: ContractMetadata
  days?: number | null
}) {
  return (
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
            [
              'Effective date',
              c.effective ? formatDate(c.effective) : 'Not specified',
            ],
            ['Expiry date', c.expiry ? formatDate(c.expiry) : 'Not specified'],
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
  )
}
