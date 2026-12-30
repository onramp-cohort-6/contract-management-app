import { ArrowRight } from 'lucide-react'

export function ContractFormSteps({ step }: { step: 'document' | 'review' }) {
  const style = (active: boolean) =>
    `rounded-full px-3 py-1.5 ${active ? 'bg-accent text-primary' : 'bg-muted text-muted-foreground'}`
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold">
      <span className={style(step === 'document')}>1 · Document</span>
      <ArrowRight size={13} className="text-muted-foreground" />
      <span className={style(step === 'review')}>2 · Review details</span>
    </div>
  )
}
