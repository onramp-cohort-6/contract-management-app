'use client'

import { useState } from 'react'
import { CalendarDays, ChevronDown, X } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { formatDate } from '@/lib/dates'

export function DatePicker({
  value,
  onChange,
  id,
  label,
  disabled = false,
  ...accessibility
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  label?: string
  disabled?: boolean
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = value ? new Date(`${value}T12:00:00`) : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        {...accessibility}
        id={id}
        aria-label={label}
        disabled={disabled}
        className="inline-flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-left text-[13px] font-medium text-foreground transition-colors aria-invalid:border-destructive hover:border-[#aeb8d0] aria-invalid:hover:border-destructive aria-invalid:data-popup-open:border-destructive hover:bg-[#fafbff] data-popup-open:border-[#aeb8d0] data-popup-open:bg-[#fafbff] w-full justify-start [&_svg]:text-muted-foreground"
        type="button"
      >
        <CalendarDays size={16} />
        <span className={value ? undefined : 'text-muted-foreground'}>
          {value ? formatDate(value) : 'Select a date'}
        </span>
        <ChevronDown size={14} className="ml-auto text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="rounded-xl border border-border bg-card text-foreground shadow-xl origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-[ease] data-starting-style:opacity-0 data-ending-style:opacity-0 data-starting-style:[transform:translateY(-3px)_scale(.98)] data-ending-style:[transform:translateY(-3px)_scale(.98)] w-auto max-w-[calc(100vw-24px)] p-2 [&_[data-slot=calendar]]:[--cell-size:min(34px,calc((100vw-60px)/7))] [&_[data-slot=calendar]]:bg-card [&_:is(th,td)]:border-0 [&_:is(th,td)]:p-0 [&_:is(th,td)]:text-center [&_select]:h-auto [&_select]:min-h-0 [&_select]:w-full [&_select]:p-0 [&_[data-selected-single=true]]:bg-primary [&_[data-selected-single=true]]:text-white"
        aria-label={label || 'Choose date'}
      >
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          captionLayout="dropdown"
          startMonth={new Date(1900, 0)}
          endMonth={new Date(2100, 11)}
          onSelect={(date) => {
            if (date) {
              const year = date.getFullYear()
              const month = String(date.getMonth() + 1).padStart(2, '0')
              const day = String(date.getDate()).padStart(2, '0')
              onChange(`${year}-${month}-${day}`)
              setOpen(false)
            }
          }}
        />
        {value && (
          <button
            className="flex w-full items-center justify-center gap-2 border-t border-border py-2 text-xs text-muted-foreground hover:text-primary"
            type="button"
            onClick={() => {
              onChange('')
              setOpen(false)
            }}
          >
            <X size={14} /> Clear date
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
