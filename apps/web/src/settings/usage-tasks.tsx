import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { api, SOURCE_LABELS, usageSource } from '@juben/contract'
import type { Usage, UsageQuery, UsageStatus, UsageTask } from '@juben/contract'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useSearchParams } from 'wouter'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Choices } from '@/components/ui/choices.tsx'
import { Hint } from '@/components/ui/hint.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { call } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatCost, formatMoment, formatSeconds } from '@/lib/format.ts'
import { SourceBadge } from './usage-charts.tsx'

const STATUSES: Record<UsageStatus, string> = { all: '全部', done: '成功', failed: '失败', unpriced: '未计价' }
/** 点表格里的标签，就只看它的。记在网址里，刷新还在。 */
const FILTERS = { project: '项目', model: '模型', provider: '供应商', source: '类型', member: '成员' }
type FilterName = keyof typeof FILTERS

interface TasksProps {
  query: UsageQuery
  usage: Usage
}

/** 一条一条的，新的在前面。 */
export function Tasks({ query, usage }: TasksProps) {
  const isTeam = query.scope === 'team'
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<UsageStatus>('all')
  const active = (Object.keys(FILTERS) as FilterName[]).flatMap((name) => {
    const value = params.get(name)
    return value && (name !== 'member' || isTeam) ? [[name, value] as const] : []
  })
  const { source, ...picked } = Object.fromEntries(active) as Partial<Record<FilterName, string>>
  const known = usageSource.safeParse(source)
  const filters = { ...picked, ...(known.success && { source: known.data }) }
  const tasks = useInfiniteQuery({
    queryKey: ['usage', 'tasks', query, status, filters],
    queryFn: ({ pageParam }) => call(api.usageTasks, { body: { ...query, ...filters, status, skip: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: ({ next }) => next,
    placeholderData: keepPreviousData,
  })
  const all = tasks.data?.pages.flatMap(({ tasks }) => tasks) ?? []
  const filter = (changes: Partial<Record<FilterName, string | null>>) =>
    setParams((params) => {
      for (const [name, value] of Object.entries(changes)) {
        if (value) params.set(name, value)
        else params.delete(name)
      }
      return params
    })

  /** 网址里记的是编号，要找到名字来显示。 */
  const nameOf = (name: FilterName, value: string): string => {
    if (name === 'source') return known.success ? SOURCE_LABELS[known.data] : value
    if (name === 'model') return value
    const tags = [
      ...all.map((task) => task[name]),
      ...(name === 'project' ? usage.projects : name === 'member' ? usage.people : []),
    ]
    return tags.find(({ key }) => key === value)?.label ?? '已经不在了的'
  }

  return (
    <section aria-label="任务" aria-busy={tasks.isPlaceholderData} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="text-sm font-semibold">
          任务 <span className="font-normal text-muted-foreground">{tasks.data?.pages[0]!.total}</span>
        </h2>
        <Choices label="看哪一种" value={status} options={STATUSES} onChange={setStatus} />
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {active.map(([name, value]) => (
            <Button
              key={name}
              size="sm"
              aria-label={`不再只看${FILTERS[name]}：${nameOf(name, value)}`}
              className="max-w-full rounded-full"
              onClick={() => filter({ [name]: null })}
            >
              <span className="truncate">
                {FILTERS[name]}：{nameOf(name, value)}
              </span>
              <Icon icon={Cancel01Icon} size={14} />
            </Button>
          ))}
          {active.length > 1 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => filter(Object.fromEntries(active.map(([name]) => [name, null])))}
            >
              清除筛选
            </Button>
          )}
        </div>
      )}
      <ListState query={tasks} isEmpty={all.length === 0} empty="没有这样的任务。">
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <Head>时间</Head>
                <Head>剧本</Head>
                <Head>项目</Head>
                <Head>模型</Head>
                <Head>{isTeam ? '成员' : '供应商'}</Head>
                <Head>类型</Head>
                <Head isRight>耗时</Head>
                <Head isRight>费用</Head>
                <Head>状态</Head>
              </tr>
            </thead>
            <tbody>
              {all.map((task) => (
                <TaskRow key={task.id} task={task} isTeam={isTeam} filters={{ ...picked, source }} onFilter={filter} />
              ))}
            </tbody>
          </table>
        </div>
        {tasks.hasNextPage && (
          <div className="mt-3 text-center">
            <Button size="sm" disabled={tasks.isFetchingNextPage} onClick={() => tasks.fetchNextPage()}>
              {tasks.isFetchingNextPage ? '正在读…' : '加载更多'}
            </Button>
          </div>
        )}
      </ListState>
    </section>
  )
}

const CELL = 'px-4 py-3'
const Head = ({ children, isRight }: { children: ReactNode; isRight?: boolean }) => (
  <th scope="col" className={cn(CELL, 'font-normal whitespace-nowrap', isRight && 'text-right')}>
    {children}
  </th>
)

interface TaskRowProps {
  task: UsageTask
  isTeam: boolean
  filters: Partial<Record<FilterName, string | undefined>>
  onFilter: (changes: Partial<Record<FilterName, string | null>>) => void
}

/** 点一行就打开那份剧本，点里面的标签就只看它的。 */
function TaskRow({ task, isTeam, filters, onFilter }: TaskRowProps) {
  const { at, script, title, project, model, provider, member, source, seconds, cost, tokens, failure } = task
  const [, navigate] = useLocation()
  const href = script && `/scripts/${script}`
  const tag = (name: FilterName, key: string, label: string, face?: ReactNode) => (
    <button
      type="button"
      aria-label={`只看${FILTERS[name]}：${label}`}
      aria-pressed={filters[name] === key}
      onClick={(event) => {
        event.stopPropagation()
        onFilter({ [name]: filters[name] === key ? null : key })
      }}
      className="max-w-full truncate rounded-full px-2 py-1 hover:bg-secondary aria-pressed:bg-secondary"
    >
      {face ?? label}
    </button>
  )
  return (
    <tr
      onClick={(event) => href && !(event.target as Element).closest('a') && navigate(href)}
      className={cn('border-t', href && 'cursor-pointer hover:bg-secondary/40')}
    >
      <td className={cn(CELL, 'whitespace-nowrap text-muted-foreground tabular-nums')}>{formatMoment(at)}</td>
      <td className={cn(CELL, 'max-w-48 truncate')}>{href ? <Link href={href}>{title}</Link> : title}</td>
      <td className={cn(CELL, 'max-w-44 pl-2')}>{tag('project', project.key, project.label)}</td>
      <td className={cn(CELL, 'max-w-56 pl-2 font-mono text-xs')}>{tag('model', model, model)}</td>
      <td className={cn(CELL, 'max-w-40 pl-2')}>
        {isTeam ? tag('member', member.key, member.label) : tag('provider', provider.key, provider.label)}
      </td>
      <td className={cn(CELL, 'pl-2 whitespace-nowrap')}>
        {tag('source', source, SOURCE_LABELS[source], <SourceBadge source={source} />)}
      </td>
      <td className={cn(CELL, 'text-right whitespace-nowrap text-muted-foreground tabular-nums')}>
        {formatSeconds(seconds)}
      </td>
      <td className={cn(CELL, 'text-right whitespace-nowrap tabular-nums', cost === null && 'text-warning')}>
        <Hint text={tokens && `输入 ${tokens.input.toLocaleString()}，输出 ${tokens.output.toLocaleString()} token`}>
          <span>{cost === null ? '未计价' : formatCost(cost)}</span>
        </Hint>
      </td>
      <td className={cn(CELL, 'whitespace-nowrap')}>
        <Hint text={failure}>
          <span className={cn('flex items-center gap-1.5', failure ? 'text-destructive' : 'text-muted-foreground')}>
            <span aria-hidden className={cn('size-1.5 rounded-full', failure ? 'bg-destructive' : 'bg-success')} />
            {failure ? '失败' : '完成'}
          </span>
        </Hint>
      </td>
    </tr>
  )
}
