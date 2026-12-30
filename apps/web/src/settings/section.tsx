import { useId } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

/** 小标题，下面一张卡片，里面一行一行的。 */
export const Section = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 space-y-2">
    <h2 id={`${id}-title`} className="px-1 text-xs text-muted-foreground">
      {title}
    </h2>
    <div className="divide-y rounded-xl border bg-card">{children}</div>
  </section>
)

interface RowProps {
  label: ReactNode
  /** 名字下面的几句话。 */
  notes?: ReactNode
  /** 放在右边。 */
  children?: ReactNode
}

export function Row({ label, notes, children }: RowProps) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="flex flex-wrap items-center justify-between gap-3 px-4.5 py-3.5">
      <div className={cn('grid min-w-0 gap-1 text-sm wrap-anywhere', notes && 'flex-1 basis-60')}>
        <div id={id}>{label}</div>
        {notes && <div className="grid gap-1 text-xs leading-relaxed text-muted-foreground">{notes}</div>}
      </div>
      {children && <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
