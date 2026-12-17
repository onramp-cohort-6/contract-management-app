import { Badge as StatusBadge } from '@/components/ui/badge'

export function Badge({ value }: { value: string }) {
  return (
    <StatusBadge
      data-status={value.toLowerCase()}
      className="[&:is([data-status=active],[data-status=completed],[data-status=low],[data-status=accepted],[data-status=match])]:bg-emerald-50 [&:is([data-status=active],[data-status=completed],[data-status=low],[data-status=accepted],[data-status=match])]:text-emerald-800 [&:is([data-status=expired],[data-status=medium],[data-status=processing],[data-status=modified])]:bg-amber-50 [&:is([data-status=expired],[data-status=medium],[data-status=processing],[data-status=modified])]:text-amber-800 [&:is([data-status=terminated],[data-status=failed],[data-status=high],[data-status=missing])]:bg-rose-50 [&:is([data-status=terminated],[data-status=failed],[data-status=high],[data-status=missing])]:text-rose-800"
    >
      <span
        className="inline-block size-1.5 shrink-0 rounded-full bg-current"
        aria-hidden="true"
      />
      {value}
    </StatusBadge>
  )
}
