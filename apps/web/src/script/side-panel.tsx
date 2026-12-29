import { Cancel01Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { useReturnFocus } from '@/lib/focus.ts'

interface SidePanelProps {
  title: string
  /** 固定在上面、不跟着滚动的部分。 */
  top?: ReactNode
  onClose: () => void
  children: ReactNode
}

/** 正文右边的面板，评论和版本共用。 */
export function SidePanel({ title, top, onClose, children }: SidePanelProps) {
  const box = useReturnFocus<HTMLElement>()
  return (
    <aside ref={box} aria-label={title} className="flex w-88 shrink-0 flex-col border-l bg-panel">
      <header className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-4">
        <h2 className="font-semibold">{title}</h2>
        <Button variant="ghost" size="icon" aria-label="关闭" onClick={onClose}>
          <Icon icon={Cancel01Icon} />
        </Button>
      </header>
      {top}
      <div className="min-h-0 flex-1 overflow-auto p-3">{children}</div>
    </aside>
  )
}
