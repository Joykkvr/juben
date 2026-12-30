import { usageSource } from '@juben/contract'
import type { Usage, UsageQuery, UsageRow, UsageSource, UsageTaskQuery, UsageTasks } from '@juben/contract'
import { newId } from '@juben/script'
import type { Prisma, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import type { Spending } from './spending.ts'

const PAGE = 50
/** 每段看几天，今天也算一天。 */
const DAYS = { today: 1, '7d': 7, '30d': 30, '90d': 90 } as const

/** 按主机所在的地方算日子。 */
const dayOf = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate())
const daysAfter = (day: Date, count: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + count)
const weekOf = (day: Date) => daysAfter(day, -((day.getDay() + 6) % 7))
const two = (value: number) => String(value).padStart(2, '0')
const dateOf = (day: Date) => `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`

/** 写完了一份，不管成没成。 */
export interface Finished {
  userId: string
  scriptId: string
  title: string
  source: UsageSource
  startedAt: Date
  spending: Spending
  failure: string | null
}

type Sum = Omit<UsageRow, 'key' | 'label'>
interface Counted {
  cost: number | null
  failure: string | null
}
const sumOf = (uses: readonly Counted[]): Sum => ({
  count: uses.length,
  cost: uses.reduce((total, { cost }) => total + (cost ?? 0), 0),
  unpriced: uses.filter(({ cost }) => cost === null).length,
})

/** 按 keyOf 分开加，花得多的在前面，一样多就看次数。名字用最近那一条的。 */
function rank<T extends Counted>(uses: readonly T[], tagOf: (use: T) => { key: string; label: string }): UsageRow[] {
  const groups = new Map<string, { label: string; uses: T[] }>()
  for (const use of uses) {
    const { key, label } = tagOf(use)
    const group = groups.get(key)
    if (group) group.uses.push(use)
    else groups.set(key, { label, uses: [use] })
  }
  return [...groups]
    .map(([key, group]) => ({ key, label: group.label, ...sumOf(group.uses) }))
    .sort((a, b) => b.cost - a.cost || b.count - a.count)
}

/** 名字以现在的为准，彻底删除了的才用当时的。 */
const named = {
  user: { select: { name: true } },
  project: { select: { name: true } },
  provider: { select: { name: true } },
} satisfies Prisma.AiUseInclude
type Named = Prisma.AiUseGetPayload<{ include: typeof named }>

/** 彻底删除了的没有编号，用当时的名字分。 */
const projectOf = ({ projectId, project, projectName }: Named) => ({
  key: projectId ?? `=${projectName}`,
  label: project?.name ?? projectName,
})
const providerOf = ({ providerId, provider, providerName }: Named) => ({
  key: providerId ?? `=${providerName}`,
  label: provider?.name ?? providerName,
})
const memberOf = ({ userId, user }: Named) => ({ key: userId, label: user.name })
const modelOf = ({ model }: Named) => ({ key: model, label: model })

/** 按编号找，或者按当时的名字找。 */
const whereTag = (id: 'projectId' | 'providerId', name: 'projectName' | 'providerName', key: string | undefined) =>
  key === undefined ? {} : key.startsWith('=') ? { [id]: null, [name]: key.slice(1) } : { [id]: key }

/** 用 AI 写了多少、花了多少。 */
export class UsageLog {
  private readonly db: Db

  constructor(db: Db) {
    this.db = db
  }

  /** 一家都没问到的不记，没有花钱，也没有什么好看的。 */
  async add({ userId, scriptId, title, source, startedAt, spending, failure }: Finished): Promise<void> {
    const { by, tokens, cost } = spending
    if (!by) return
    // 写的时候剧本、供应商都可能被彻底删除。
    const [script, provider] = await Promise.all([
      this.db.script.findUnique({ where: { id: scriptId }, include: { project: true } }),
      this.db.provider.findUnique({ where: { id: by.id } }),
    ])
    await this.db.aiUse.create({
      data: {
        id: newId(),
        startedAt,
        ms: Date.now() - startedAt.getTime(),
        userId,
        source,
        scriptId: script?.id ?? null,
        title: script?.title ?? title,
        projectId: script?.projectId ?? null,
        projectName: script?.project.name ?? '',
        providerId: provider?.id ?? null,
        providerName: by.name,
        model: by.modelKey,
        inputTokens: tokens?.input ?? null,
        outputTokens: tokens?.output ?? null,
        cost,
        failure,
      },
    })
  }

  async summary({ scope, range, member }: UsageQuery, me: User): Promise<Usage> {
    const now = new Date()
    const whose = this.whose({ scope, member }, me)
    const start = startOf(range, now)
    const [uses, before, members] = await Promise.all([
      this.db.aiUse.findMany({
        where: { ...whose, ...(start && { startedAt: { gte: start } }) },
        include: named,
        orderBy: { startedAt: 'desc' },
      }),
      start && this.costBetween(whose, new Date(start.getTime() * 2 - now.getTime()), start),
      this.db.user.count({ where: { disabledAt: null, role: { not: 'viewer' } } }),
    ])
    const bucket = range === 'today' || range === '7d' || range === '30d' ? 'day' : 'week'
    const first = start ?? uses.at(-1)?.startedAt ?? now
    return {
      totals: {
        ...sumOf(uses),
        failed: uses.filter(({ failure }) => failure !== null).length,
        before,
        sources: {
          script: uses.filter(({ source }) => source === 'script').length,
          topic: uses.filter(({ source }) => source === 'topic').length,
        },
        active: new Set(uses.map(({ userId }) => userId)).size,
        members,
      },
      bucket,
      trend: trendOf(uses, bucket, first, now),
      models: rank(uses, modelOf),
      projects: rank(uses, projectOf),
      people: scope === 'team' ? rank(uses, memberOf) : [],
    }
  }

  async tasks(query: UsageTaskQuery, me: User): Promise<UsageTasks> {
    const { range, status, project, provider, model, source, skip } = query
    const start = startOf(range, new Date())
    const where: Prisma.AiUseWhereInput = {
      ...this.whose(query, me),
      ...(start && { startedAt: { gte: start } }),
      ...(status === 'done' && { failure: null }),
      ...(status === 'failed' && { failure: { not: null } }),
      ...(status === 'unpriced' && { cost: null }),
      ...whereTag('projectId', 'projectName', project),
      ...whereTag('providerId', 'providerName', provider),
      ...(model !== undefined && { model }),
      ...(source !== undefined && { source }),
    }
    const [total, uses] = await Promise.all([
      this.db.aiUse.count({ where }),
      this.db.aiUse.findMany({
        where,
        include: named,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        skip,
        take: PAGE,
      }),
    ])
    const next = skip + uses.length
    return {
      total,
      tasks: uses.map((use) => ({
        id: use.id,
        at: use.startedAt.toISOString(),
        script: use.scriptId,
        title: use.title,
        project: projectOf(use),
        model: use.model,
        provider: providerOf(use),
        member: memberOf(use),
        source: usageSource.parse(use.source),
        seconds: use.ms / 1000,
        cost: use.cost,
        tokens:
          use.inputTokens === null || use.outputTokens === null
            ? null
            : { input: use.inputTokens, output: use.outputTokens },
        failure: use.failure,
      })),
      next: uses.length > 0 && next < total ? next : null,
    }
  }

  private whose({ scope, member }: Pick<UsageQuery, 'scope' | 'member'>, me: User): { userId?: string } {
    if (scope === 'mine') return { userId: me.id }
    return member === undefined ? {} : { userId: member }
  }

  private async costBetween(whose: { userId?: string }, from: Date, to: Date): Promise<number> {
    const { _sum } = await this.db.aiUse.aggregate({
      where: { ...whose, startedAt: { gte: from, lt: to } },
      _sum: { cost: true },
    })
    return _sum.cost ?? 0
  }
}

/** 这一段从什么时候开始。看全部时是 null。 */
const startOf = (range: UsageQuery['range'], now: Date): Date | null =>
  range === 'all' ? null : daysAfter(dayOf(now), 1 - DAYS[range])

/** 从第一天到今天，一天或者一周一根柱子，没有花钱的也在。 */
function trendOf(
  uses: readonly { startedAt: Date; cost: number | null }[],
  bucket: Usage['bucket'],
  first: Date,
  now: Date,
): Usage['trend'] {
  const bucketOf = (at: Date) => (bucket === 'day' ? dayOf(at) : weekOf(dayOf(at)))
  const costs = new Map<string, number>()
  for (let start = bucketOf(first); start <= now; start = daysAfter(start, bucket === 'day' ? 1 : 7)) {
    costs.set(dateOf(start), 0)
  }
  for (const { startedAt, cost } of uses) {
    const start = dateOf(bucketOf(startedAt))
    // 主机的时钟往回拨过的话，会有比现在还晚的。
    if (costs.has(start)) costs.set(start, costs.get(start)! + (cost ?? 0))
  }
  return [...costs].map(([start, cost]) => ({ start, cost }))
}
