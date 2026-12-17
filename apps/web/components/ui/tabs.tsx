'use client'

import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from '@/lib/utils'

export const Tabs = TabsPrimitive.Root
export const TabsContent = TabsPrimitive.Panel

type TabsListProps = Omit<TabsPrimitive.List.Props, 'className'> & {
  className?: string
}
type TabsTriggerProps = Omit<TabsPrimitive.Tab.Props, 'className'> & {
  className?: string
}

export function TabsList({ className, ...props }: TabsListProps) {
  return (
    <TabsPrimitive.List
      activateOnFocus
      className={cn(
        'mb-5 flex min-w-0 flex-wrap items-center gap-x-6 gap-y-0 border-b border-border @max-[460px]/workspace:gap-x-[15px]',
        className,
      )}
      {...props}
    />
  )
}

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  return (
    <TabsPrimitive.Tab
      className={cn(
        'min-h-11 border-b-2 border-transparent px-0.5 py-2.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-active:border-primary data-active:font-semibold data-active:text-primary @max-[460px]/workspace:text-xs',
        className,
      )}
      {...props}
    />
  )
}
