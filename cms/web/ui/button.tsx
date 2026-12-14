// Adapted from supabase/supabase ff12dda7; Apache-2.0. See vendor/supabase/NOTICE.md.
'use client'

import { cva, type VariantProps } from 'class-variance-authority'
import { Slot as SlotPrimitive } from 'radix-ui'
import * as React from 'react'

import { cn } from './cn'
import { getExplicitTabIndex } from './getExplicitTabIndex'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-[13px] font-normal transition-colors focus-ring disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-[#006239] border border-[#1f8a5b] text-[#fafafa] hover:bg-[#00744a] hover:border-[#2fae73]',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-[#363636] bg-[#1f1f1f] text-[#ededed] hover:bg-[#2a2a2a] hover:border-[#454545]',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-[34px] px-3',
        sm: 'h-8 rounded-md px-2.5',
        lg: 'h-11 rounded-md px-8',
        icon: 'h-[34px] w-[34px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, disabled, tabIndex, ...props }, ref) => {
    const Comp = asChild ? SlotPrimitive.Slot : 'button'
    const computedTabIndex = getExplicitTabIndex(tabIndex, disabled)

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
        disabled={disabled}
        tabIndex={computedTabIndex}
      />
    )
  }
)
Button.displayName = 'Button'

export { Button, buttonVariants }
