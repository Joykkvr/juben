import * as Primitive from '@radix-ui/react-toggle-group'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

interface ChoicesProps<T extends string> {
  label: string
  value: T
  options: Record<T, ReactNode>
  onChange: (value: T) => void
  className?: string
}

/** 并排的几个按钮，选一个。 */
export const Choices = <T extends string>({ label, value, options, onChange, className }: ChoicesProps<T>) => (
  <Primitive.Root
    type="single"
    aria-label={label}
    value={value}
    // 再点一次已经选中的，会说「一个都没选」。
    onValueChange={(next) => next && onChange(next as T)}
    className={cn('flex w-fit flex-wrap items-center gap-1', className)}
  >
    {(Object.keys(options) as T[]).map((key) => (
      <Primitive.Item
        key={key}
        value={key}
        className="inline-flex h-9 min-w-9 items-center justify-center rounded-md border border-input px-2 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground data-[state=on]:bg-secondary data-[state=on]:text-foreground"
      >
        {options[key]}
      </Primitive.Item>
    ))}
  </Primitive.Root>
)
