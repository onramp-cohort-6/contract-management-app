import type { ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function PasswordInput({
  visible,
  onToggle,
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, 'type'> & {
  visible: boolean
  onToggle: () => void
}) {
  return (
    <div className="relative min-w-0">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        className={cn('pr-12 [&::-ms-reveal]:hidden', className)}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-controls={props.id}
        onClick={onToggle}
        disabled={props.disabled}
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </Button>
    </div>
  )
}
