import { api } from '@juben/contract'
import type { UsageQuery, UsageRange } from '@juben/contract'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'wouter'
import { ListState } from '@/components/shell.tsx'
import { Choices } from '@/components/ui/choices.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { call } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { USAGE_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { SettingsLayout } from './layout.tsx'
import { Ranking, Totals, Trend } from './usage-charts.tsx'
import { Tasks } from './usage-tasks.tsx'

const RANGES: Record<UsageRange, string> = {
  today: '今天',
  '7d': '7 天',
  '30d': '30 天',
  '90d': '90 天',
  all: '全部',
}
const EVERYONE = 'everyone'

/** 用 AI 写了多少、花了多少。看哪一段、谁的，都记在网址里，刷新还在。排法和 Atelier 的一样。 */
export function UsagePage() {
  const isAdmin = useSignedIn().user.role === 'admin'
  const [params, setParams] = useSearchParams()
  const scope = isAdmin && params.get('scope') === 'team' ? 'team' : 'mine'
  const range = (Object.keys(RANGES) as UsageRange[]).find((range) => range === params.get('range')) ?? '30d'
  const member = (scope === 'team' && params.get('member')) || undefined
  const query: UsageQuery = { scope, range, ...(member && { member }) }
  const usage = useQuery({
    queryKey: ['usage', query],
    queryFn: () => call(api.usage, { body: query }),
    // 换一段时，先留着刚才的，免得整页闪一下。
    placeholderData: keepPreviousData,
  })
  const change = (name: string, value: string) =>
    setParams((params) => {
      if (value) params.set(name, value)
      else params.delete(name)
      if (name === 'scope') params.delete('member')
      return params
    })
  const { data } = usage
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () => call(api.members),
    enabled: scope === 'team',
  })

  return (
    <SettingsLayout href={USAGE_HREF}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {isAdmin && (
          <Choices
            label="看谁的"
            value={scope}
            options={{ mine: '我的', team: '团队' }}
            onChange={(scope) => change('scope', scope)}
          />
        )}
        <Choices label="看多久的" value={range} options={RANGES} onChange={(range) => change('range', range)} />
      </div>
      {scope === 'team' && members.data && (
        <Picker
          aria-label="成员"
          className="w-44"
          value={member ?? EVERYONE}
          options={[
            { key: EVERYONE, label: '全部成员' },
            ...members.data.map(({ id, name }) => ({ key: id, label: name })),
          ]}
          onChange={(key) => change('member', key === EVERYONE ? '' : key)}
        />
      )}
      <ListState query={usage} isEmpty={data?.totals.count === 0} empty="这一段时间没有用 AI 写过。">
        {data && data.totals.count > 0 && (
          <div aria-busy={usage.isPlaceholderData} className={cn('space-y-6', usage.isPlaceholderData && 'opacity-50')}>
            <Totals totals={data.totals} isTeam={scope === 'team'} />
            <Trend trend={data.trend} bucket={data.bucket} />
            <div className="grid gap-4 md:grid-cols-2">
              <Ranking title="按模型" rows={data.models} />
              <Ranking title="按项目" rows={data.projects} />
              {data.people.length > 0 && <Ranking title="按成员" rows={data.people} />}
            </div>
            <Tasks query={query} usage={data} />
          </div>
        )}
      </ListState>
    </SettingsLayout>
  )
}
