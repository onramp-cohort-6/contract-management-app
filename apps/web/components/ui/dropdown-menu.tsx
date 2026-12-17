'use client'

import { Menu } from '@base-ui/react/menu'
import { cn } from '@/lib/utils'

export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger

export function DropdownMenuContent({
  className,
  children,
  ...props
}: Omit<Menu.Popup.Props, 'className'> & { className?: string }) {
  return (
    <Menu.Portal>
      <Menu.Positioner className="z-[100]" align="end" sideOffset={6}>
        <Menu.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            'rounded-xl border border-border bg-card text-foreground shadow-xl origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-[ease] data-starting-style:opacity-0 data-ending-style:opacity-0 data-starting-style:[transform:translateY(-3px)_scale(.98)] data-ending-style:[transform:translateY(-3px)_scale(.98)] max-h-(--available-height) min-w-44 max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain p-1.5',
            className,
          )}
          {...props}
        >
          {children}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  )
}

export function DropdownMenuItem({
  className,
  ...props
}: Omit<Menu.Item.Props, 'className'> & { className?: string }) {
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      className={cn(
        'flex min-h-9 min-w-0 cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] leading-snug outline-none [overflow-wrap:anywhere] data-highlighted:bg-muted data-disabled:opacity-45 [&.destructive]:text-rose-700 [&.destructive[data-highlighted]]:bg-rose-50',
        className,
      )}
      {...props}
    />
  )
}

export function DropdownMenuSeparator() {
  return (
    <div
      data-slot="dropdown-menu-separator"
      role="separator"
      className="my-1 border-t border-border"
    />
  )
}
