import { STATUS_LABELS } from '@juben/contract'
import type { ScriptStatus } from '@juben/contract'
import { cn } from '@/lib/cn.ts'

const COLORS: Record<ScriptStatus, string> = {
  draft: 'bg-secondary text-muted-foreground',
  review: 'bg-warning/10 text-warning',
  approved: 'bg-success/10 text-success',
}

/** 剧本名旁边的「草稿」「待批准」「已批准」。 */
export const StatusTag = ({ status }: { status: ScriptStatus }) => (
  <span className={cn('shrink-0 rounded-md px-1.5 text-xs leading-5', COLORS[status])}>{STATUS_LABELS[status]}</span>
)
