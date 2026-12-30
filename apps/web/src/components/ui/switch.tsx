import * as Primitive from '@radix-ui/react-switch'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn.ts'

interface SwitchProps extends ComponentProps<typeof Primitive.Root> {
  size?: 'sm' | 'default'
}

/** 两种大小都和 Atelier 的一样，小的用在一行一行挨得紧的列表里。 */
export const Switch = ({ size = 'default', className, ...props }: SwitchProps) => (
  <Primitive.Root
    className={cn(
      'inline-flex shrink-0 items-center rounded-full border border-transparent transition-colors disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input',
      size === 'sm' ? 'h-4 w-7' : 'h-5 w-9',
      className,
    )}
    {...props}
  >
    <Primitive.Thumb
      className={cn(
        'pointer-events-none block rounded-full transition-transform data-[state=checked]:bg-primary-foreground data-[state=unchecked]:translate-x-px data-[state=unchecked]:bg-foreground',
        size === 'sm' ? 'size-3 data-[state=checked]:translate-x-3' : 'size-4 data-[state=checked]:translate-x-4',
      )}
    />
  </Primitive.Root>
)
