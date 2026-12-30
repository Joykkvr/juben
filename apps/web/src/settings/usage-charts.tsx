import { SOURCE_LABELS } from '@juben/contract'
import type { Usage, UsageRow, UsageSource } from '@juben/contract'
import type { ReactNode } from 'react'
import { Hint } from '@/components/ui/hint.tsx'
import { cn } from '@/lib/cn.ts'
import { formatCost } from '@/lib/format.ts'

const SOURCE_TONES: Record<UsageSource, string> = {
  script: 'bg-brand-2/15 text-brand-2',
  topic: 'bg-brand-3/15 text-brand-3',
}

/** 从哪里写的：剧本，还是选题。 */
export const SourceBadge = ({ source, count }: { source: UsageSource; count?: number }) => (
  <span className={cn('inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs', SOURCE_TONES[source])}>
    {SOURCE_LABELS[source]}
    {count !== undefined && ` ${count}`}
  </span>
)

const percentOf = (part: number, all: number) => `${((part / all) * 100).toFixed(1)}%`

const Card = ({
  label,
  value,
  isWarning,
  children,
}: {
  label: string
  value: ReactNode
  isWarning?: boolean
  children?: ReactNode
}) => (
  <div className={cn('space-y-2 rounded-xl border bg-card p-5', isWarning && 'border-warning')}>
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className={cn('text-base font-semibold tabular-nums', isWarning && 'text-warning')}>{value}</p>
    {children && <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">{children}</div>}
  </div>
)

const Pill = ({ children, isUp }: { children: ReactNode; isUp?: boolean }) => (
  <span className={cn('rounded-full px-2 py-0.5', isUp ? 'bg-primary/15 text-primary' : 'bg-secondary')}>
    {children}
  </span>
)

/** 最上面一排：花了多少、写了几次、失败了多少。 */
export function Totals({ totals, isTeam }: { totals: Usage['totals']; isTeam: boolean }) {
  const { count, cost, unpriced, failed, before, sources, active, members } = totals
  const change = before ? ((cost - before) / before) * 100 : null
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card label={isTeam ? '全员花费' : '花费'} value={formatCost(cost)}>
        {before !== null && (
          <Pill isUp={change !== null && change > 0}>
            {change === null ? '上期无花费' : `较上期 ${change >= 0 ? '+' : ''}${change.toFixed(1)}%`}
          </Pill>
        )}
      </Card>
      <Card label="写作次数" value={count}>
        {(Object.keys(SOURCE_LABELS) as UsageSource[]).map(
          (source) => sources[source] > 0 && <SourceBadge key={source} source={source} count={sources[source]} />,
        )}
      </Card>
      <Card label="失败率" value={percentOf(failed, count)}>
        <Pill>{failed} 次失败</Pill>
      </Card>
      {unpriced > 0 && (
        <Card label="未计价" value={`${unpriced} 次`} isWarning>
          占 {percentOf(unpriced, count)}，没有填单价的算不出花了多少
        </Card>
      )}
      {isTeam && <Card label="活跃成员" value={`${active} / ${members}`} />}
    </div>
  )
}

const DAY_MS = 86_400_000

/** 现在是不是在这根柱子的这一段里。 */
function isNow(start: string, bucket: Usage['bucket']): boolean {
  const ago = Date.now() - new Date(`${start}T00:00`).getTime()
  return ago >= 0 && ago < (bucket === 'week' ? 7 : 1) * DAY_MS
}

/** 每天，或者每周花了多少。 */
export function Trend({ trend, bucket }: Pick<Usage, 'trend' | 'bucket'>) {
  const max = Math.max(...trend.map(({ cost }) => cost)) || 1
  return (
    <section aria-label="花费趋势" className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-sm font-medium">花费趋势</h2>
      <div className="overflow-x-auto">
        <div className="relative isolate flex h-44 min-w-full items-end gap-2">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 flex flex-col justify-between pb-px">
            {[0, 1, 2].map((line) => (
              <div key={line} className="border-t border-dashed" />
            ))}
          </div>
          {trend.map(({ start, cost }) => {
            const label = `${start}${bucket === 'week' ? ' 这一周' : ''} · ${formatCost(cost)}`
            return (
              <Hint key={start} text={label}>
                {/* 整条都能指着看，不用对准矮的柱子。 */}
                <div role="img" aria-label={label} className="flex h-full min-w-4 flex-1 items-end">
                  <div
                    className={cn(
                      'min-h-0.5 w-full rounded-sm',
                      isNow(start, bucket) ? 'bg-primary' : cost === 0 ? 'bg-border' : 'bg-primary/30',
                    )}
                    style={{ height: `${(cost / max) * 100}%` }}
                  />
                </div>
              </Hint>
            )
          })}
        </div>
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{trend[0]?.start.slice(5)}</span>
        <span>{trend.length > 1 && trend.at(-1)!.start.slice(5)}</span>
      </div>
    </section>
  )
}

const TONES = ['bg-brand-4', 'bg-brand-2', 'bg-brand-3', 'bg-primary']

/** 花得多的排在前面。 */
export function Ranking({ title, rows }: { title: string; rows: UsageRow[] }) {
  const max = Math.max(...rows.map(({ cost }) => cost)) || 1
  return (
    <section aria-label={title} className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-sm font-medium">{title}</h2>
      <ul className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_max-content] gap-x-3 gap-y-4">
        {rows.map(({ key, label, count, cost, unpriced }, at) => {
          const tone = TONES[at % TONES.length]
          return (
            <Hint key={key} text={`${label} · ${count} 次${unpriced ? `，${unpriced} 次未计价，没有算进去` : ''}`}>
              <li className="col-span-3 grid grid-cols-subgrid items-center text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden className={cn('size-2 shrink-0 rounded-full', tone)} />
                  <span className="truncate">{label}</span>
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                  <span className={cn('block h-full rounded-full', tone)} style={{ width: `${(cost / max) * 100}%` }} />
                </span>
                <span className="text-right whitespace-nowrap tabular-nums">
                  {formatCost(cost)}
                  {unpriced > 0 && <span className="text-muted-foreground"> +未计价</span>}
                </span>
              </li>
            </Hint>
          )
        })}
      </ul>
    </section>
  )
}
