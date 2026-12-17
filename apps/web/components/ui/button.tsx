'use client'

import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const surface =
  'button min-h-10 gap-2 rounded-lg border border-border bg-card px-3.5 text-[13px] font-semibold text-foreground shadow-[0_1px_2px_#18243808]'
const outlineHover = 'enabled:hover:border-control-hover enabled:hover:bg-muted'
const buttonVariants = cva(
  'group/button inline-flex shrink-0 items-center justify-center select-none outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: cn(
          surface,
          'border-primary bg-primary text-primary-foreground enabled:hover:border-primary-hover enabled:hover:bg-primary-hover',
        ),
        outline: cn(surface, outlineHover),
        secondary: cn(
          surface,
          'bg-secondary text-secondary-foreground enabled:hover:bg-secondary/80',
        ),
        destructive: cn(
          surface,
          'border-rose-200 text-rose-700 enabled:hover:border-rose-300 enabled:hover:bg-rose-50',
        ),
        ghost: 'rounded-lg hover:bg-muted hover:text-primary',
        link: 'button link min-h-0 gap-2 rounded-lg p-0 text-left text-[13px] font-semibold whitespace-normal text-primary hover:underline underline-offset-4',
      },
      size: {
        default: '',
        xs: 'min-h-6 px-2 text-xs',
        sm: 'min-h-8 px-2.5 text-xs',
        lg: 'min-h-11 px-4',
        icon: 'size-8',
        'icon-xs': 'size-6',
        'icon-sm': 'size-7',
        'icon-lg': 'size-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

type ButtonProps = Omit<ButtonPrimitive.Props, 'className'> &
  VariantProps<typeof buttonVariants> & { className?: string }

function Button({
  className,
  variant,
  size,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Button, buttonVariants }
