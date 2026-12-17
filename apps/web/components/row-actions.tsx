'use client'

import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import {
  MoreHorizontal,
  Eye,
  Pencil,
  Download,
  Trash2,
  GitCompare,
  UserMinus,
  XCircle,
  ArrowRight,
} from 'lucide-react'

type Action = {
  label: string
  onClick: () => void
  destructive?: boolean
  disabled?: boolean
}

function actionIcon(label: string) {
  const name = label.toLowerCase()
  if (name.startsWith('view')) return Eye
  if (name.startsWith('edit')) return Pencil
  if (name.startsWith('download')) return Download
  if (name.startsWith('delete')) return Trash2
  if (name.startsWith('remove')) return UserMinus
  if (name.startsWith('revoke')) return XCircle
  if (name.startsWith('compare')) return GitCompare
  return ArrowRight
}

export function RowActions({
  label,
  actions,
}: {
  label: string
  actions: Action[]
}) {
  if (!actions.length) return null
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className="icon-button inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-primary row-actions-trigger"
        aria-label={label}
      >
        <MoreHorizontal size={18} />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {actions.map((action, index) => {
          const Icon = actionIcon(action.label)
          return (
            <MenuItemGroup
              key={action.label}
              separator={Boolean(
                action.destructive &&
                index > 0 &&
                !actions[index - 1].destructive,
              )}
              action={action}
              Icon={Icon}
            />
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function MenuItemGroup({
  action,
  separator,
  Icon,
}: {
  action: Action
  separator: boolean
  Icon: typeof Eye
}) {
  return (
    <>
      {separator && <DropdownMenuSeparator />}
      <DropdownMenuItem
        disabled={action.disabled}
        className={action.destructive ? 'destructive' : undefined}
        onClick={action.onClick}
      >
        <Icon size={15} aria-hidden="true" />
        <span className="min-w-0 break-words">{action.label}</span>
      </DropdownMenuItem>
    </>
  )
}
