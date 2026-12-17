import { emptyClass } from '@/components/layout-classes'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { analyze, Source } from '../mock-analysis'
import { useState, type ReactNode } from 'react'
import { RefreshCw, Sparkles } from 'lucide-react'

export function ContractSummary({
  summaryGenerated,
  analysis,
  canEdit,
  ready,
  waiting,
  viewSource,
  onGenerate,
}: {
  summaryGenerated: boolean
  analysis: ReturnType<typeof analyze>
  canEdit: boolean
  ready: boolean
  waiting: ReactNode
  viewSource: (source: Source) => void
  onGenerate: () => void
}) {
  const [analysisError, setAnalysisError] = useState(false)
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>AI summary</CardTitle>
          <CardDescription>
            A plain-English overview of your agreement.
          </CardDescription>
        </div>
        {canEdit && ready && (
          <div className="button-row flex min-w-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              type="button"
              className="border-dashed text-muted-foreground shadow-none"
              onClick={() => setAnalysisError(true)}
            >
              Simulate failure
            </Button>
            <Button
              variant="outline"
              size="default"
              type="button"
              onClick={() => {
                setAnalysisError(false)
                onGenerate()
              }}
            >
              <RefreshCw size={14} />{' '}
              {summaryGenerated ? 'Regenerate' : 'Generate summary'}
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {!ready ? (
          waiting
        ) : analysisError ? (
          <div className={`${emptyClass}`} role="alert">
            <strong>Summary generation failed</strong>
            <p>
              Something went wrong in this simulated analysis. Your contract is
              still available.
            </p>
            {canEdit && (
              <Button
                variant="outline"
                size="default"
                type="button"
                onClick={() => {
                  setAnalysisError(false)
                  onGenerate()
                }}
              >
                Retry generation
              </Button>
            )}
          </div>
        ) : !summaryGenerated ? (
          <div className={`${emptyClass}`}>
            <Sparkles size={22} />
            <strong>No summary yet</strong>
            <p>Generate a summary to review the important terms.</p>
          </div>
        ) : (
          <div className="grid gap-0 [&>div]:min-w-0 [&>div]:border-b [&>div]:border-border [&>div]:py-4 [&>div:last-child]:border-b-0 [&>div:last-child]:pb-0 [&_h3]:text-sm [&_h3]:font-semibold [&_p]:my-2 [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:text-muted-foreground [&_p]:[overflow-wrap:anywhere]">
            {(
              [
                ['Parties', analysis.parties],
                ['Effective date', analysis.effectiveDate],
                ['Expiry date', analysis.expiryDate],
                ['Payment conditions', analysis.payment],
                ['Renewal terms', analysis.renewal],
                ['Termination', analysis.termination],
                ['Liability', analysis.liability],
              ] as const
            ).map(([title, ref]) =>
              ref ? (
                <div key={title}>
                  <h3>{title}</h3>
                  <p>{ref.text}</p>
                  <Button
                    variant="link"
                    size="default"
                    type="button"
                    onClick={() => viewSource(ref)}
                  >
                    View {ref.label} · Page {ref.page}
                  </Button>
                </div>
              ) : null,
            )}
            {!analysis.parties &&
              !analysis.payment &&
              !analysis.renewal &&
              !analysis.termination &&
              !analysis.liability &&
              !analysis.effectiveDate &&
              !analysis.expiryDate && (
                <div className={`${emptyClass}`}>
                  <strong>No supported summary found</strong>
                  <p>Review the document directly.</p>
                </div>
              )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
