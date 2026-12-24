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
import { ExtractionReview } from './extraction-review'
import { validDate } from '../contract-query'
import { ContractDetailsCard } from './contract-details-card'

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
      <ContractDetailsCard contract={c} />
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
