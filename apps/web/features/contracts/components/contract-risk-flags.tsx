import { calloutClass, emptyClass } from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/badge'
import type { analyze, Source } from '../mock-analysis'
import type { ReactNode } from 'react'
import { AlertTriangle, FileText } from 'lucide-react'

export function ContractRiskFlags({
  risks,
  ready,
  waiting,
  viewSource,
}: {
  risks: ReturnType<typeof analyze>['risks']
  ready: boolean
  waiting: ReactNode
  viewSource: (source: Source) => void
}) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Potential risk flags</CardTitle>
          <CardDescription>
            Points worth reviewing in this agreement.
          </CardDescription>
        </div>
        {ready && <Badge value={`${risks.length} findings`} />}
      </CardHeader>
      <CardContent>
        {!ready ? (
          waiting
        ) : (
          <>
            <div className={`${calloutClass}`}>
              <AlertTriangle size={16} /> AI findings are simulated, intended
              for review and do not constitute legal advice.
            </div>
            {risks.length ? (
              risks.map((r) => (
                <div
                  className="mt-3 rounded-lg border border-border p-4 [&_strong]:text-sm [&_strong]:font-semibold [&_p]:my-2 [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:text-muted-foreground [&_p]:[overflow-wrap:anywhere]"
                  key={r.title}
                >
                  <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
                    <strong>{r.title}</strong>
                    <Badge value={r.severity} />
                  </div>
                  <p>{r.description}</p>
                  <Button
                    variant="link"
                    size="default"
                    type="button"
                    onClick={() => viewSource(r.source)}
                  >
                    <FileText size={13} /> View {r.source.label} · Page{' '}
                    {r.source.page}
                  </Button>
                </div>
              ))
            ) : (
              <div className={`${emptyClass}`}>
                <strong>No supported risk flags found</strong>
                <p>
                  Review the document directly; this simulation is not a legal
                  review.
                </p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
