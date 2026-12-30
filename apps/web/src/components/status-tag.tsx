import { STATUS_LABELS } from '@juben/contract'
import type { ScriptStatus } from '@juben/contract'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import type { WorkState } from '@/lib/works.ts'

const GREY = 'bg-secondary text-muted-foreground'
const AMBER = 'bg-warning/10 text-warning'
const GREEN = 'bg-success/10 text-success'

const SCRIPT_COLORS: Record<ScriptStatus, string> = { draft: GREY, review: AMBER, approved: GREEN }
const WORK_COLORS: Record<WorkState, string> = { 待制作: GREY, 已出片: AMBER, 已发布: GREEN }

const Tag = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className={cn('shrink-0 rounded-md px-1.5 text-xs leading-5', color)}>{children}</span>
)

/** 剧本名旁边的「草稿」「待批准」「已批准」。 */
export const StatusTag = ({ status }: { status: ScriptStatus }) => (
  <Tag color={SCRIPT_COLORS[status]}>{STATUS_LABELS[status]}</Tag>
)

/** 片名旁边的「待制作」「已出片」「已发布」。 */
export const WorkTag = ({ state }: { state: WorkState }) => <Tag color={WORK_COLORS[state]}>{state}</Tag>
