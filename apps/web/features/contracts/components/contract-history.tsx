import { emptyClass } from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import type { Contract } from '@/lib/demo-models'
import { RefreshCw } from 'lucide-react'
import { formatDate } from '@/lib/demo-data'

export function ContractHistory({
  contract: c,
}: {
  contract: Pick<Contract, 'history'>
}) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Activity history</CardTitle>
          <CardDescription>
            A record of status changes to this contract.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {c.history.length ? (
          c.history.toReversed().map((h, i) => (
            <div
              className="flex min-w-0 items-start gap-3 border-t border-border py-4 [&_strong]:text-sm [&_strong]:font-semibold [&_strong]:[overflow-wrap:anywhere]"
              key={i}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-primary">
                <RefreshCw size={13} />
              </span>
              <div>
                <strong>
                  {h.from} → {h.to}
                </strong>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                  {h.by} · {formatDate(h.date)}
                </p>
              </div>
            </div>
          ))
        ) : (
          <div className={`${emptyClass}`}>
            <strong>No activity yet</strong>
            <p>Status changes will appear here.</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
