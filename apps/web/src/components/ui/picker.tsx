import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import * as Primitive from '@radix-ui/react-select'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { Icon } from './icon.tsx'

export interface PickerProps extends Omit<ComponentProps<typeof Primitive.Trigger>, 'value' | 'onChange'> {
  value: string
  /** 空的编号不能用，Radix 拿它表示没有选。 */
  options: readonly { key: string; label: ReactNode }[]
  onChange: (key: string) => void
  placeholder?: string
  isSmall?: boolean
}

/** 点开来选一个，和 Atelier 的下拉框一个样子。 */
export const Picker = ({ value, options, onChange, placeholder, isSmall, className, ...props }: PickerProps) => (
  <Primitive.Root value={value} onValueChange={onChange}>
    <Primitive.Trigger
      className={cn(
        'flex w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input px-3 whitespace-nowrap transition-colors disabled:opacity-50 data-placeholder:text-muted-foreground [&>span]:truncate',
        isSmall ? 'h-8 text-xs' : 'h-9 text-sm',
        className,
      )}
      {...props}
    >
      <Primitive.Value placeholder={placeholder} />
      <Primitive.Icon className="shrink-0 text-muted-foreground">
        <Icon icon={ArrowDown01Icon} />
      </Primitive.Icon>
    </Primitive.Trigger>
    <Primitive.Portal>
      <Primitive.Content
        position="popper"
        sideOffset={4}
        className="relative z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-x-hidden overflow-y-auto rounded-lg border bg-popover shadow-float"
      >
        <Primitive.Viewport className="p-1">
          {options.map(({ key, label }) => (
            <Primitive.Item
              key={key}
              value={key}
              className="relative flex w-full cursor-pointer items-center rounded-md py-2 pr-8 pl-2 text-sm outline-none select-none data-highlighted:bg-secondary"
            >
              <Primitive.ItemText>{label}</Primitive.ItemText>
              <Primitive.ItemIndicator className="absolute right-2">
                <Icon icon={Tick02Icon} />
              </Primitive.ItemIndicator>
            </Primitive.Item>
          ))}
        </Primitive.Viewport>
      </Primitive.Content>
    </Primitive.Portal>
  </Primitive.Root>
)
