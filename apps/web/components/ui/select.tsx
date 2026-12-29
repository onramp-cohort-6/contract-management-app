'use client'

import { Select as SelectPrimitive } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Select = SelectPrimitive.Root
export const SelectValue = SelectPrimitive.Value

export function SelectTrigger({
  className,
  children,
  ...props
}: Omit<SelectPrimitive.Trigger.Props, 'className'> & { className?: string }) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        'pactly-select-trigger group/select inline-flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-left text-[13px] font-medium text-foreground transition-colors aria-invalid:border-destructive hover:border-[#aeb8d0] aria-invalid:hover:border-destructive aria-invalid:data-popup-open:border-destructive hover:bg-[#fafbff] data-popup-open:border-[#aeb8d0] data-popup-open:bg-[#fafbff] justify-between [&>:first-child]:min-w-0 [&>:first-child]:truncate',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon className="flex shrink-0 text-muted-foreground transition-transform group-data-popup-open/select:rotate-180">
        <ChevronDown size={15} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

export function SelectContent({
  className,
  children,
  ...props
}: Omit<SelectPrimitive.Popup.Props, 'className'> & { className?: string }) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        className="z-[100]"
        sideOffset={6}
        alignItemWithTrigger={false}
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn(
            'rounded-xl border border-border bg-card text-foreground shadow-xl origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-[ease] data-starting-style:opacity-0 data-ending-style:opacity-0 data-starting-style:[transform:translateY(-3px)_scale(.98)] data-ending-style:[transform:translateY(-3px)_scale(.98)] min-w-[min(max(160px,var(--anchor-width,160px)),calc(100vw-24px))] max-w-[min(340px,var(--available-width,340px),calc(100vw-24px))] overflow-hidden',
            className,
          )}
          {...props}
        >
          <SelectPrimitive.List className="max-h-[min(300px,var(--available-height,300px))] overflow-y-auto p-1.5">
            <SelectPrimitive.Group>{children}</SelectPrimitive.Group>
          </SelectPrimitive.List>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

export function SelectItem({
  className,
  children,
  ...props
}: Omit<SelectPrimitive.Item.Props, 'className'> & { className?: string }) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        'flex min-h-9 min-w-0 cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] leading-snug outline-none [overflow-wrap:anywhere] data-highlighted:bg-muted data-disabled:opacity-45 justify-between data-selected:bg-accent data-selected:font-semibold data-selected:text-primary',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="min-w-0 flex-1 break-words">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="flex shrink-0 text-primary">
        <Check size={15} />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}
