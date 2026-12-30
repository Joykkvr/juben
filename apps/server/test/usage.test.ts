import { api } from '@juben/contract'
import type { UsageQuery, UsageTaskQuery } from '@juben/contract'
import { newId } from '@juben/script'
import { expect, it, vi } from 'vitest'
import { keepsSilent, modelOf, providerOf, refuses, startFakeAi, uses } from './fake-ai.ts'
import { startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { later } from './temporary.ts'

const STORY = '小兔子拆快递，拆出来一个小汤圆。'
const SHOT = { size: '中景', seconds: 5, visual: '拆箱', camera: '平视', sound: '', dialogue: [] }
const WRITTEN = JSON.stringify({
  segments: [{ title: '家里', shots: [SHOT, SHOT, SHOT] }],
  post: { title: '好运', body: '来了。', tags: ['汤圆'] },
})
const aiPatience = { retryMs: [5], silenceMs: 200, tryMs: 300, listMs: 300 }

async function setUp() {
  const [ai, host] = await Promise.all([startFakeAi(), startTeam({ aiPatience })])
  later(ai.close)
  const quiet = vi.spyOn(console, 'log').mockImplementation(() => {})
  later(() => quiet.mockRestore())
  ai.always(uses(1_000, 2_000, WRITTEN))
  const { owner, dataDir, project } = host
  const provider = await owner.call(api.addProvider, {
    body: providerOf(ai.url, {
      name: '甲',
      models: [modelOf('Vendor/Big', { input: 2, output: 8 }), modelOf('small')],
    }),
  })
  const usage = (query: Partial<UsageQuery> = {}, who: Computer = owner) =>
    who.call(api.usage, { body: { scope: 'mine', range: '30d', ...query } })
  const tasks = (query: Partial<UsageTaskQuery> = {}, who: Computer = owner) =>
    who.call(api.usageTasks, { body: { scope: 'mine', range: '30d', status: 'all', skip: 0, ...query } })
  /** 写一份，等到记下来。 */
  const use = async (title: string, { who = owner, model }: { who?: Computer; model?: string } = {}) => {
    const before = (await tasks({}, who)).total
    const { id } = await host.write(title, STORY)
    await who.call(api.writeStoryboard, { params: { id }, body: { segments: 1, note: '', ...(model && { model }) } })
    await vi.waitFor(async () => expect((await tasks({}, who)).total).toBe(before + 1), 5_000)
    return id
  }
  const { user: me } = await owner.call(api.me)
  /** 直接记一条以前的。 */
  const past = (startedAt: Date, cost: number | null, more: { user?: string; title?: string } = {}) => {
    tamper(
      dataDir,
      `INSERT INTO ai_uses (id, started_at, ms, user_id, source, title, project_id, project_name, provider_id, provider_name, model, cost)
       VALUES (?, ?, 1000, ?, 'topic', ?, ?, '线上出游', ?, '甲', 'big', ?)`,
      newId(),
      startedAt.toISOString().replace('Z', '+00:00'),
      more.user ?? me.id,
      more.title ?? '以前的',
      project.id,
      provider.id,
      cost,
    )
  }
  return { ...host, ai, provider, usage, tasks, use, past, me }
}

/** 几天前的中午。 */
const daysAgo = (days: number) => {
  const day = new Date()
  day.setDate(day.getDate() - days)
  day.setHours(12, 0, 0, 0)
  return day
}

it('写一份记一条：谁、哪份、用的哪家、多少 tokens、多少钱', async () => {
  const { me, project, provider, usage, tasks, use } = await setUp()
  expect(await usage()).toMatchObject({ totals: { count: 0, cost: 0, before: 0 }, models: [], projects: [] })
  const id = await use('小熊拆快递')
  const {
    total,
    next,
    tasks: [task],
  } = await tasks()
  expect([total, next]).toEqual([1, null])
  expect(task).toMatchObject({
    script: id,
    title: '小熊拆快递',
    project: { key: project.id, label: '线上出游' },
    model: 'big',
    provider: { key: provider.id, label: '甲' },
    member: { key: me.id, label: me.name },
    source: 'script',
    tokens: { input: 1_000, output: 2_000 },
    failure: null,
  })
  // 1000 × 2 元 + 2000 × 8 元，每百万。
  expect(task!.cost).toBeCloseTo(0.018, 10)
  expect(task!.seconds).toBeLessThan(5)
  const { totals, models, projects, people } = await usage()
  expect(totals).toMatchObject({ count: 1, unpriced: 0, failed: 0, sources: { script: 1, topic: 0 } })
  expect(totals.cost).toBeCloseTo(0.018, 10)
  expect(models).toMatchObject([{ key: 'big', label: 'big', count: 1 }])
  expect(projects).toMatchObject([{ key: project.id, label: '线上出游', count: 1 }])
  expect(people).toEqual([])
})

it('让它改了一次的，两次加在一起；没填单价、没说用量、写了一半断了的，算不出来', async () => {
  const { ai, tasks, use } = await setUp()
  const last = async () => (await tasks()).tasks[0]!
  ai.next(uses(100, 50, '我不会写'))
  await use('改了一次')
  expect(await last()).toMatchObject({ tokens: { input: 1_100, output: 2_050 }, failure: null })
  expect((await last()).cost).toBeCloseTo((1_100 * 2 + 2_050 * 8) / 1e6, 10)

  await use('没填单价', { model: 'small' })
  expect(await last()).toMatchObject({ model: 'small', cost: null, tokens: { input: 1_000, output: 2_000 } })

  ai.next((response) => {
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: WRITTEN } }] })}\n\ndata: [DONE]\n\n`)
  })
  await use('没说用量')
  expect(await last()).toMatchObject({ cost: null, tokens: null, failure: null })

  ai.next((response) => {
    response.write('data: {"choices":[{"delta":{"content":"一半"}}]}\n\n')
    setTimeout(() => response.destroy(), 20)
  })
  await use('断了')
  expect(await last()).toMatchObject({ cost: null, failure: expect.stringContaining('断') as string })
  // 一个字都没收到的，没有花钱。
  ai.next(refuses(404))
  await use('不行')
  expect(await last()).toMatchObject({ cost: 0, tokens: { input: 0, output: 0 } })
  expect((await last()).failure).toContain('这个地址上没有 AI 接口')
  ai.next(keepsSilent, keepsSilent)
  await use('没反应')
  expect((await last()).failure).toContain('AI 接口一直没有反应')

  const titles = async (status: UsageTaskQuery['status']) => (await tasks({ status })).tasks.map(({ title }) => title)
  expect(await titles('failed')).toEqual(['没反应', '不行', '断了'])
  expect(await titles('done')).toEqual(['没说用量', '没填单价', '改了一次'])
  expect(await titles('unpriced')).toEqual(['断了', '没说用量', '没填单价'])
})

it('编辑只看得到自己的，管理员能看全部、能挑一个人看，只能看的人都看不到', async () => {
  const { owner, invite, use, usage, tasks, me } = await setUp()
  const lin = await invite('小林', 'editor')
  const linId = (await lin.call(api.me)).user.id
  await use('老张写的')
  await use('小林写的', { who: lin })
  await use('小林又写的', { who: lin })
  expect((await tasks({}, lin)).tasks.map(({ title }) => title)).toEqual(['小林又写的', '小林写的'])
  expect(await usage({}, lin)).toMatchObject({ totals: { count: 2 }, people: [] })
  // 自己的那边说了只看谁也不管用。
  expect((await tasks({ member: me.id }, lin)).total).toBe(2)
  for (const ask of [usage, tasks]) {
    await expect(ask({ scope: 'team' }, lin)).rejects.toMatchObject({ code: 'forbidden' })
  }

  const team = await usage({ scope: 'team' })
  expect(team.totals).toMatchObject({ count: 3, active: 2, members: 2 })
  expect(team.people).toMatchObject([
    { key: linId, label: '小林', count: 2 },
    { key: me.id, label: me.name, count: 1 },
  ])
  expect((await tasks({ scope: 'team', member: linId })).total).toBe(2)
  expect((await usage({ scope: 'team', member: linId })).totals.count).toBe(2)
  expect((await usage()).totals.count).toBe(1)

  const viewer = await invite('小周', 'viewer')
  for (const ask of [usage, tasks]) await expect(ask({}, viewer)).rejects.toMatchObject({ code: 'forbidden' })
  await expect(owner.call(api.usage, { body: { scope: 'mine', range: '1y' as '7d' } })).rejects.toMatchObject({
    code: 'invalid',
  })
})

it('按天、按周画出来，没有花钱的那几天也在，和前面同样长的一段比', async () => {
  const { past, usage } = await setUp()
  past(new Date(), 1)
  past(daysAgo(3), 2)
  past(daysAgo(3), null)
  past(daysAgo(20), 4)
  past(daysAgo(80), 8)
  past(daysAgo(200), 16)
  const costs = async (range: UsageQuery['range']) => {
    const { totals, trend, bucket } = await usage({ range })
    expect(trend.reduce((sum, { cost }) => sum + cost, 0)).toBe(totals.cost)
    return { bars: trend.length, bucket, cost: totals.cost, before: totals.before, unpriced: totals.unpriced }
  }
  expect(await costs('today')).toEqual({ bars: 1, bucket: 'day', cost: 1, before: 0, unpriced: 0 })
  expect(await costs('7d')).toEqual({ bars: 7, bucket: 'day', cost: 3, before: 0, unpriced: 1 })
  expect(await costs('30d')).toEqual({ bars: 30, bucket: 'day', cost: 7, before: 0, unpriced: 1 })
  expect(await costs('90d')).toMatchObject({ bucket: 'week', cost: 15, before: 0 })
  expect(await costs('all')).toMatchObject({ bucket: 'week', cost: 31, before: null })
  past(daysAgo(10), 32)
  expect((await costs('7d')).before).toBe(32)

  const { trend } = await usage({ range: '7d' })
  const text = (day: Date) =>
    [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
  expect(trend[3]).toEqual({ start: text(daysAgo(3)), cost: 2 })
  expect(trend.at(-1)).toEqual({ start: text(new Date()), cost: 1 })
  // 一周从周一开始，中间一周都不少。
  const weeks = (await usage({ range: 'all' })).trend.map(({ start }) => new Date(`${start}T12:00`))
  expect(weeks.every((day) => day.getDay() === 1)).toBe(true)
  for (const [i, day] of weeks.entries()) {
    if (i > 0) expect(Math.round((day.getTime() - weeks[i - 1]!.getTime()) / 86_400_000)).toBe(7)
  }
})

it('一页一页拿，能按项目、模型、供应商和从哪里写的来筛；删掉的还认得出来', async () => {
  const { owner, provider, project, past, tasks, use, usage } = await setUp()
  for (let i = 0; i < 60; i += 1) past(new Date(Date.now() - i * 60_000), 1, { title: `第 ${i} 条` })
  const first = await tasks()
  expect(first).toMatchObject({ total: 60, next: 50 })
  expect(first.tasks).toHaveLength(50)
  const second = await tasks({ skip: first.next! })
  expect(second.next).toBeNull()
  expect([...first.tasks, ...second.tasks].map(({ title }) => title)).toEqual(
    Array.from({ length: 60 }, (_, i) => `第 ${i} 条`),
  )

  await use('剧本页写的', { model: 'small' })
  const total = async (query: Partial<UsageTaskQuery>) => (await tasks(query)).total
  expect(await total({ source: 'script' })).toBe(1)
  expect(await total({ model: 'small' })).toBe(1)
  expect(await total({ model: 'big', provider: provider.id, project: project.id })).toBe(60)
  expect(await total({ model: 'big', provider: '0123456789abcdef' })).toBe(0)

  await owner.call(api.removeProvider, { params: { id: provider.id } })
  const { tasks: after } = await tasks({ model: 'small' })
  expect(after).toMatchObject([{ provider: { key: '=甲', label: '甲' } }])
  expect(await total({ provider: '=甲' })).toBe(61)
  expect(await total({ provider: '=乙' })).toBe(0)
  expect((await usage()).models).toMatchObject([{ key: 'big' }, { key: 'small' }])
})
