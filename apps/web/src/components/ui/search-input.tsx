import { Search01Icon } from '@hugeicons/core-free-icons'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn.ts'
import { Icon } from './icon.tsx'
import { Input } from './input.tsx'

/** 边打字边筛选的框。 */
export const SearchInput = ({ className, ...props }: ComponentProps<'input'>) => (
  <span className={cn('relative block w-56', className)}>
    <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">
      <Icon icon={Search01Icon} />
    </span>
    <Input type="search" autoComplete="off" spellCheck={false} className="bg-transparent pl-9" {...props} />
  </span>
)
