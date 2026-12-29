'use client'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

type Option<Value> = Value | { value: Value; label: string; disabled?: boolean }
type PactlySelectProps<Value extends string> = {
  items: readonly Option<Value>[]
  value: Value
  onValueChange: (value: Value) => void
  id?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
  className?: string
  disabled?: boolean
}

export function PactlySelect<Value extends string>({
  items,
  value,
  onValueChange,
  id,
  'aria-label': ariaLabel,
  className,
  disabled,
  ...accessibility
}: PactlySelectProps<Value>) {
  const options = items.map((option) =>
    typeof option === 'string'
      ? { value: option, label: option, disabled: false }
      : option,
  )

  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
    >
      <SelectTrigger
        {...accessibility}
        id={id}
        aria-label={ariaLabel}
        className={className}
      >
        <SelectValue className="min-w-0 flex-1 truncate" />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
