import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { api, MAX_TOPICS } from '@juben/contract'
import type { Script } from '@juben/contract'
import { contentOf, readScriptDoc } from '@juben/script'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { hangsUp, keepsSilent, providerOf, refuses, says, startFakeAi } from './fake-ai.ts'
import { dayAgo, divertFeishu, FEISHU, row, startFakeFeishu } from './fake-feishu.ts'
import { filesHolding, inLogs, onDisk, slowDatabase, startHost, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { open } from './peer.ts'
import { later } from './temporary.ts'

const on = (id: string) => ({ params: { id } })
const written = JSON.stringify({
  segments: [{ title: '厨房', shots: [{ size: '中景', seconds: 15, visual: '小兔子拆纸箱' }] }],
  post: { title: '好运到了', body: '明年请多关照。', tags: ['清河小馆'] },
})

const logs: unknown[][] = []
beforeEach(() => {
  logs.length = 0
  for (const name of ['log', 'warn', 'error', 'info'] as const) {
    const spy = vi.spyOn(console, name).mockImplementation((...line) => void logs.push(line))
    later(() => spy.mockRestore())
  }
})

async function setUp() {
  const [ai, feishu, host] = await Promise.all([
    startFakeAi(),
    startFakeFeishu(),
    startTeam({ aiPatience: { retryMs: [], silenceMs: 5_000 }, feishuMs: 500 }),
  ])
  later(ai.close)
  later(feishu.close)
  later(divertFeishu(feishu.url))
  const today = dayAgo(0)
  feishu.state.rows = [
    row('rec1', `${today} 15:00 第1条`, '晒年终总结'),
    row('rec2', `${today} 15:00 第2条`, '堆雪人'),
    row('rec3', `${today} 09:00 第1条`, '抢车票'),
  ]
  ai.always(says('好'))
  const { owner, project } = host
  const fillAi = () => owner.call(api.addProvider, { body: providerOf(ai.url) })
  const fill = (more: { appId?: string; secret?: string | undefined; table?: string } = {}) => {
    const { secret, ...body } = { ...FEISHU, ...more }
    return owner.call(api.updateFeishuSettings, { body: { ...body, ...(secret && { secret }) } })
  }
  /** 还差哪一样没填。 */
  const missing = async () => (await owner.call(api.feishu)).missing
  const topics = (who: Computer = owner) => who.call(api.topics)
  const pick = (ids: string[], who: Computer = owner, projectId = project.id, segments = 1) =>
    who.call(api.writeTopics, { ...on(projectId), body: { topics: ids, segments } })
  const scripts = (who: Computer = owner) => who.call(api.scripts, on(project.id))
  /** 两样都填好，AI 按格式写。 */
  const ready = async () => {
    await fillAi()
    await fill()
    ai.always(says(written))
    ai.asked.length = 0
    feishu.asked.length = 0
  }
  /** 等 AI 都写完，返回项目里的剧本。 */
  const finished = async (): Promise<Script[]> => {
    for (;;) {
      const list = await scripts()
      if (list.every((script) => script.ai !== 'writing')) return list
      await wait(10)
    }
  }
  /** 读了几次表格。 */
  const reads = () => feishu.asked.filter(({ path }) => path.endsWith('/search')).length
  return { ...host, ai, feishu, fillAi, fill, missing, topics, pick, scripts, ready, finished, reads }
}

describe('填飞书表格', () => {
  it('读到了才存，说出读到几条；密钥谁都看不到', async () => {
    const { owner, dataDir, fill } = await setUp()
    expect(await owner.call(api.feishuSettings)).toEqual({ appId: '', table: '', hasSecret: false })
    const { appId, table, secret } = FEISHU
    expect(await fill({ table: `${table}?table=tbl1&view=vew2` })).toEqual({ appId, table, hasSecret: true, found: 3 })
    expect(await (await owner.fetch('/api/feishu/settings')).json()).toEqual({ appId, table, hasSecret: true })
    expect(filesHolding(dataDir, secret)).toEqual([join(dataDir, 'secrets.json')])
  })

  it('没读成就说明原因，什么都不存；填好的不会被填错的冲掉', async () => {
    const { owner, feishu, fill, fillAi, missing } = await setUp()
    await fillAi()
    await expect(fill({ secret: 'wrong' })).rejects.toMatchObject({
      code: 'invalid',
      message: expect.stringMatching(/^App Secret 不对/) as string,
    })
    expect(await owner.call(api.feishuSettings)).toMatchObject({ appId: '', hasSecret: false })
    expect(await missing()).toBe('table')

    await fill()
    await expect(fill({ secret: 'wrong' })).rejects.toThrow('App Secret 不对')
    await expect(fill({ table: 'https://qinghe.feishu.cn/base/Other' })).rejects.toThrow('找不到这张表格')
    feishu.once('tables', keepsSilent)
    await expect(fill()).rejects.toThrow('飞书一直没有反应')
    expect(await owner.call(api.feishuSettings)).toMatchObject({ table: FEISHU.table, hasSecret: true })
    expect(await missing()).toBe(null)
  })

  it('只换表格不用重新填密钥；换了应用就要，存着的密钥不会和别的应用一起发出去', async () => {
    const { feishu, fill } = await setUp()
    await expect(fill({ secret: undefined })).rejects.toThrow('请填 App Secret')
    await fill()
    await expect(fill({ secret: undefined })).resolves.toMatchObject({ found: 3 })
    feishu.asked.length = 0
    await expect(fill({ appId: 'cli_other', secret: undefined })).rejects.toThrow('换了飞书应用，要重新填 App Secret')
    expect(feishu.asked).toEqual([])
  })

  it('和 AI 的密钥放在一起，先填哪个都行，换了一个另一个还在', async () => {
    const { owner, fill, fillAi, missing } = await setUp()
    expect(await missing()).toBe('table')
    await fill()
    expect(await missing()).toBe('ai')
    await fillAi()
    expect(await missing()).toBe(null)
    await fill()
    expect(await missing()).toBe(null)
    expect(await owner.call(api.ai)).toMatchObject({ isReady: true })
  })

  it('只换表格的时候别人换了密钥，旧密钥不会把新的冲掉', async () => {
    const { ready, feishu, invite, fill, topics } = await setUp()
    await ready()
    const li = await invite('老李', 'admin')
    const { arrived, release } = feishu.hold('search')
    const slow = fill({ secret: undefined })
    await arrived
    feishu.state.secret = 'brand-new-secret'
    await li.call(api.updateFeishuSettings, { body: { ...FEISHU, secret: 'brand-new-secret' } })
    release()
    await expect(slow).rejects.toMatchObject({
      code: 'conflict',
      message: '刚才别人换了 App Secret，所以没有保存。请看一眼现在填的，再保存一次',
    })
    expect(await topics()).toHaveLength(3)
    await fill({ secret: undefined })
    expect(await topics()).toHaveLength(3)
  })

  it('正在存的时候有人来问，等存完再答，不会说没有填', async () => {
    slowDatabase()
    const { ready, feishu, fill, missing } = await setUp()
    await ready()
    // 每次都换一个应用。先写密钥、再写编号，中间有一阵子对不上。
    for (let round = 0; round < 10; round += 1) {
      feishu.state.appId = `cli_${round}`
      let isSaved = false
      const saving = fill({ appId: feishu.state.appId }).finally(() => (isSaved = true))
      while (!isSaved) expect(await missing()).toBe(null)
      await saving
    }
  })

  it('密钥和凭证不进数据库、备份和日志', async () => {
    const { owner, dataDir, ai, feishu, ready, topics, pick, finished } = await setUp()
    await ready()
    feishu.once('tables', refuses(400, { code: 1, msg: `坏了 ${FEISHU.secret} token-1` }))
    await expect(topics()).rejects.toThrow('飞书说：坏了 *** ***（1）')
    ai.next(refuses(404, { error: { message: '不行' } }))
    await pick(['rec1', 'rec2'])
    await finished()
    await owner.call(api.backUp)
    while ((await owner.call(api.hostStatus)).backup.last === null) await wait(10)
    expect(filesHolding(dataDir, FEISHU.table).some((file) => file.endsWith('.db.gz'))).toBe(true)
    expect(filesHolding(dataDir, FEISHU.secret)).toEqual([join(dataDir, 'secrets.json')])
    expect(filesHolding(dataDir, 'token-')).toEqual([])
    expect(inLogs(logs)).toContain('没写成')
    expect(inLogs(logs)).not.toMatch(/feishu-secret|token-|年终总结|堆雪人/)
  })

  it('重新启动以后还在；数据库换成旧的，密钥对不上，提示重新填', async () => {
    const { dataDir, fill, fillAi, close } = await setUp()
    await fillAi()
    await fill()
    await close()
    const again = await startHost(dataDir)
    await again.enter()
    expect(await again.owner.call(api.feishu)).toEqual({ isOn: true, missing: null })
    expect(await again.owner.call(api.topics)).toHaveLength(3)

    tamper(dataDir, "UPDATE settings SET value = 'cli_old' WHERE key = 'feishu_app'")
    expect(await again.owner.call(api.feishuSettings)).toMatchObject({ appId: 'cli_old', hasSecret: false })
    expect(await again.owner.call(api.feishu)).toEqual({ isOn: true, missing: 'table' })
    await expect(again.owner.call(api.topics)).rejects.toThrow('还没有填飞书表格，请管理员到「设置」的「插件」里填好')
  })

  it('没动过开关的，填好就算打开；关掉以后看不了也写不了，再打开不用重新填', async () => {
    const { owner, ready, fill, feishu, topics, pick, scripts } = await setUp()
    const now = () => owner.call(api.feishu)
    const turn = (isOn: boolean) => owner.call(api.switchFeishu, { body: { isOn } })
    expect(await now()).toEqual({ isOn: false, missing: 'table' })
    await ready()
    expect(await now()).toEqual({ isOn: true, missing: null })
    expect(await topics()).toHaveLength(3)

    expect(await turn(false)).toEqual({ isOn: false, missing: null })
    feishu.asked.length = 0
    const off = '「飞书选题」关着，请管理员到「设置」的「插件」里打开'
    await expect(topics()).rejects.toMatchObject({ code: 'invalid', message: off })
    await expect(pick(['rec1'])).rejects.toThrow(off)
    expect(await scripts()).toEqual([])
    expect(feishu.asked).toEqual([])

    // 关着的时候换了表格，也不会自己打开。
    await fill()
    expect(await now()).toEqual({ isOn: false, missing: null })
    expect(await turn(true)).toEqual({ isOn: true, missing: null })
    expect(await topics()).toHaveLength(3)
  })

  it('先打开、还没填的时候，说清楚差的是表格', async () => {
    const { owner, topics } = await setUp()
    expect(await owner.call(api.switchFeishu, { body: { isOn: true } })).toEqual({ isOn: true, missing: 'table' })
    await expect(topics()).rejects.toThrow('还没有填飞书表格')
  })

  it('只有管理员能看、能改；选题编辑也能看、能写，只读的人不行', async () => {
    const { ready, invite, topics, pick } = await setUp()
    await ready()
    const [lin, qing] = [await invite('小林', 'editor'), await invite('阿青', 'viewer')]
    for (const who of [lin, qing]) {
      await expect(who.call(api.feishuSettings)).rejects.toMatchObject({ code: 'forbidden' })
      await expect(who.call(api.updateFeishuSettings, { body: FEISHU })).rejects.toMatchObject({ code: 'forbidden' })
      await expect(who.call(api.switchFeishu, { body: { isOn: false } })).rejects.toMatchObject({ code: 'forbidden' })
    }
    expect(await lin.call(api.feishu)).toEqual({ isOn: true, missing: null })
    expect(await topics(lin)).toHaveLength(3)
    expect((await pick(['rec1'], lin)).ids).toHaveLength(1)
    await expect(qing.call(api.feishu)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(topics(qing)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(pick(['rec1'], qing)).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('列选题', () => {
  it('1 分钟内不重复读，几个人同时打开只读一次；没读成的不记着', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    later(() => void vi.useRealTimers())
    const { ready, feishu, topics, reads } = await setUp()
    await ready()
    const later1 = (ms: number) => vi.setSystemTime(Date.now() + ms)
    const lists = await Promise.all([topics(), topics(), topics()])
    expect(lists.map((list) => list.map(({ id }) => id))).toEqual(Array(3).fill(['rec1', 'rec2', 'rec3']))
    later1(59_000)
    await topics()
    expect(reads()).toBe(1)
    later1(2_000)
    feishu.state.rows.pop()
    expect(await topics()).toHaveLength(2)
    expect(reads()).toBe(2)

    later1(61_000)
    feishu.once('search', refuses(200, { code: 1254290, msg: 'TooManyRequest' }))
    await expect(topics()).rejects.toThrow('飞书太忙了')
    expect(await topics()).toHaveLength(2)
  })

  it('标出写成了哪份剧本：回收站里的不算；再写一版、复制出来的也算，有几份时是最早的那份', async () => {
    const { ready, owner, topics, pick, finished } = await setUp()
    await ready()
    const mark = async () => (await topics()).map(({ script }) => script?.title ?? null)
    expect(await mark()).toEqual([null, null, null])
    const [id] = (await pick(['rec2'])).ids as [string]
    expect(await mark()).toEqual([null, '堆雪人', null])
    await finished()

    await owner.call(api.writeStoryboard, { ...on(id), body: { segments: 1, note: '' } })
    await finished()
    const copy = await owner.call(api.copyScript, on(id))
    expect((await topics())[1]!.script).toEqual({ id, title: '堆雪人', state: 'written' })
    await owner.call(api.trashScript, on(id))
    expect(await mark()).toEqual([null, '堆雪人 第 2 版', null])
    const [edition] = (await finished()).filter(({ title }) => title === '堆雪人 第 2 版')
    await owner.call(api.trashScript, on(edition!.id))
    expect((await topics())[1]!.script).toMatchObject({ id: copy.id, title: '堆雪人 副本' })
    await owner.call(api.trashScript, on(copy.id))
    expect(await mark()).toEqual([null, null, null])
    await owner.call(api.restore, { body: { type: 'script', id } })
    expect(await mark()).toEqual([null, '堆雪人', null])
  })

  it('重新存过一次，以前读到的就不用了：换了表格，或者刚改好权限', async () => {
    const { ready, feishu, topics, fill } = await setUp()
    await ready()
    const rows = feishu.state.rows
    feishu.state.rows = []
    expect(await topics()).toEqual([])
    // 还是这一张，这回读得到了。
    feishu.state.rows = rows
    await expect(fill()).resolves.toMatchObject({ found: 3 })
    expect(await topics()).toHaveLength(3)

    // 存的时候，有人正在读原来的，读得很慢。
    await fill()
    const { arrived, release } = feishu.hold('search')
    const old = topics()
    await arrived
    feishu.state.base = 'Other'
    feishu.state.rows = [row('rec9', `${dayAgo(0)} 21:00 第1条`, '看星星')]
    await fill({ table: 'https://qinghe.feishu.cn/base/Other' })
    const ids = async () => (await topics()).map(({ id }) => id)
    expect(await ids()).toEqual(['rec9'])
    release()
    expect(await old).toHaveLength(3)
    expect(await ids()).toEqual(['rec9'])
  })
})

describe('勾上就写', () => {
  it('每条建一份，全文放在最前面，AI 接着写；列表里看得出写到哪了', async () => {
    const { ready, ai, dataDir, owner, pick, scripts, finished } = await setUp()
    await ready()
    const releases: (() => void)[] = []
    ai.always(async (response, asked) => {
      await new Promise<void>((done) => releases.push(done))
      await says(written)(response, asked)
    })
    const { ids } = await pick(['rec1', 'rec3'])
    const states = async () =>
      (await scripts()).map(({ title, ai: state, segmentCount }) => [title, state, segmentCount])
    expect((await states()).sort()).toEqual([
      ['抢车票', 'writing', 0],
      ['晒年终总结', 'writing', 0],
    ])
    while (releases.length < 2) await wait(5)
    for (const release of releases) release()
    expect((await finished()).map(({ id }) => id).sort()).toEqual([...ids].sort())
    expect((await states()).sort()).toEqual([
      ['抢车票', 'idle', 1],
      ['晒年终总结', 'idle', 1],
    ])

    const blocks = readScriptDoc(onDisk(dataDir, ids[0]!).doc).children.map((node) => [
      node.type.name,
      node.textContent,
    ])
    expect(blocks.slice(0, 9)).toEqual([
      ['paragraph', '晒年终总结'],
      ['paragraph', '来源：抖音'],
      ['paragraph', '介绍：（视频文案）晒年终总结'],
      ['paragraph', '原文：https://www.example.com/share/video/rec1/?from=1'],
      ['paragraph', '出场：小兔子、小萝卜'],
      ['paragraph', '小故事：晒年终总结的小故事。'],
      ['heading', '发布文案'],
      ['paragraph', '好运到了'],
      ['paragraph', '明年请多关照。'],
    ])
    expect(blocks.slice(-2).map(([type]) => type)).toEqual(['segment', 'shot'])
    const sent = JSON.stringify(ai.asked.map(({ body }) => body))
    for (const words of ['晒年终总结的小故事。', '抢车票的小故事。', '正好 1 格']) expect(sent).toContain(words)
    const names = (await owner.call(api.history, on(ids[0]!))).map((item) => 'name' in item && item.name)
    expect(names).toEqual(['AI 写的原稿', 'AI 写之前'])
  })

  it('写过的跳过，两个人同时勾同一条也只写一次', async () => {
    slowDatabase()
    const { ready, ai, invite, pick, scripts, finished } = await setUp()
    await ready()
    const lin = await invite('小林', 'editor')
    const both = await Promise.all([pick(['rec1', 'rec2']), pick(['rec2', 'rec1'], lin), pick(['rec1', 'rec1'])])
    expect(both.flatMap(({ ids }) => ids)).toHaveLength(2)
    expect((await finished()).map(({ title }) => title).sort()).toEqual(['堆雪人', '晒年终总结'])
    expect(ai.asked).toHaveLength(2)
    expect(await pick(['rec1', 'rec3'])).toMatchObject({ ids: [expect.any(String)] })
    expect(await pick(['rec1'])).toEqual({ ids: [] })
    expect(await scripts()).toHaveLength(3)
  })

  it('没写成的标出来，再勾一次就接着写那一份，不另建；两个人同时勾也只写一次', async () => {
    slowDatabase()
    const { ready, owner, dataDir, ai, invite, topics, pick, finished } = await setUp()
    await ready()
    const lin = await invite('小林', 'editor')
    const stateOf = async (index: number) => (await topics())[index]!.script?.state ?? null
    let release = () => {}
    const isReleased = new Promise<void>((done) => (release = done))
    ai.next(async (response) => {
      await isReleased
      refuses(404, { error: { message: '不行' } })(response)
    })
    const { ids } = await pick(['rec1'])
    expect(await stateOf(0)).toBe('writing')
    expect(await pick(['rec1'], lin)).toEqual({ ids: [] })
    release()
    await finished()
    expect(await stateOf(0)).toBe('unfinished')

    const both = await Promise.all([pick(['rec1']), pick(['rec1'], lin)])
    expect(both.flatMap((made) => made.ids)).toEqual(ids)
    expect(await finished()).toMatchObject([{ id: ids[0], ai: 'idle', segmentCount: 1 }])
    expect(await stateOf(0)).toBe('written')
    expect(ai.asked).toHaveLength(2)
    const { totals } = await owner.call(api.usage, { body: { scope: 'team', range: 'today' } })
    expect(totals).toMatchObject({ count: 2, failed: 1, sources: { script: 0, topic: 2 } })

    // 没写成，但是人已经接着写了、批准了，就不再动它，也不再提。
    ai.next(refuses(404, { error: { message: '不行' } }))
    await pick(['rec2'])
    expect((await finished()).map((script) => script.ai).sort()).toEqual(['failed', 'idle'])
    tamper(dataDir, "UPDATE scripts SET status = 'approved' WHERE title = '堆雪人'")
    expect(await stateOf(1)).toBe('written')
    expect(await pick(['rec2'])).toEqual({ ids: [] })
    expect((await finished()).map((script) => script.ai)).toEqual(['idle', 'idle'])
    tamper(dataDir, "UPDATE scripts SET status = 'draft', shot_count = 1 WHERE title = '堆雪人'")
    expect(await stateOf(1)).toBe('written')
    expect((await finished()).map((script) => script.ai)).toEqual(['idle', 'idle'])
  })

  it('没写成的那份，有人只留了自己写的文案：不动它，说清楚是哪一条；小故事还在的，另建一份来写', async () => {
    const { owner, ready, ai, topics, pick, finished } = await setUp()
    await ready()
    ai.next(refuses(404, { error: { message: '不行' } }))
    const { ids } = await pick(['rec1'])
    await finished()
    const peer = await open(owner, ids[0]!).ready()
    const content = contentOf(peer.doc)
    const block = (name: string, words: string) => {
      const element = new Y.XmlElement(name)
      element.insert(0, [new Y.XmlText(words)])
      return element
    }
    content.delete(0, content.length)
    content.insert(0, [block('heading', '发布文案'), block('paragraph', '人写的文案')])
    await peer.saved()
    await expect(pick(['rec1', 'rec2'])).rejects.toMatchObject({
      code: 'invalid',
      message: '「晒年终总结」没有开始写：没有找到小故事。先把它写在剧本开头，再让 AI 写分镜',
    })
    expect(await finished()).toHaveLength(1)

    content.insert(0, [block('paragraph', '人改过的小故事')])
    await peer.saved()
    ai.next(refuses(404, { error: { message: '不行' } }))
    const again = await pick(['rec1'])
    expect(again.ids).not.toEqual(ids)
    await finished()
    // 又没写成，下次接着用新的那份，不会越建越多。
    expect(await pick(['rec1'])).toEqual(again)
    expect((await finished()).map(({ title }) => title).sort()).toEqual(['晒年终总结', '晒年终总结 第 2 版'])
    expect((await topics())[0]!.script).toEqual({ id: again.ids[0], title: '晒年终总结 第 2 版', state: 'written' })
    expect(JSON.stringify(ai.asked.at(-1)!.body)).toContain('人改过的小故事')
    expect(peer.text).toContain('人写的文案')
    expect(peer.text).not.toContain('小兔子拆纸箱')
  })

  it('中间一条没建成：前面的照样写，说清楚；再勾一次接着写后面的', async () => {
    const { ready, dataDir, feishu, pick, scripts, finished } = await setUp()
    await ready()
    tamper(
      dataDir,
      `CREATE TRIGGER broken BEFORE INSERT ON scripts WHEN NEW.title = '堆雪人' BEGIN SELECT RAISE(ABORT, '坏了'); END`,
    )
    const all = ['rec1', 'rec2', 'rec3']
    await expect(pick(all)).rejects.toMatchObject({ code: 'internal' })
    expect(await finished()).toMatchObject([{ title: '晒年终总结', segmentCount: 1 }])
    tamper(dataDir, 'DROP TRIGGER broken')
    expect((await pick(all)).ids).toHaveLength(2)
    expect((await finished()).map(({ segmentCount }) => segmentCount)).toEqual([1, 1, 1])

    // 太长的先拦下来，说出是哪一条，一份都不建。
    feishu.state.rows = [
      row('rec4', `${dayAgo(0)} 21:00 第1条`, '看星星'),
      row('rec5', `${dayAgo(0)} 21:00 第2条`, '写长信', { story: '长'.repeat(20_000) }),
    ]
    await expect(pick(['rec4', 'rec5'])).rejects.toMatchObject({
      code: 'invalid',
      message: '「写长信」超过 2 万字，AI 写不了，请不要勾它',
    })
    expect(await scripts()).toHaveLength(3)
  })

  it('AI 接口没填、项目没了、选题找不到了，说清楚，一份都不建', async () => {
    const { ready, fill, owner, feishu, topics, pick, scripts, project } = await setUp()
    await expect(topics()).rejects.toThrow('还没有填飞书表格')
    await fill()
    await expect(pick(['rec1'])).rejects.toThrow('还没有能用的文字 AI 接口，请管理员到「设置」的「供应商」里加一家')
    await ready()
    await expect(pick(['rec1', '没有的'])).rejects.toMatchObject({
      code: 'conflict',
      message: '有的选题在飞书里找不到了，请重新打开「飞书选题」再选',
    })
    await expect(pick([])).rejects.toThrow('先勾上要写的选题')
    await expect(pick(Array<string>(MAX_TOPICS + 1).fill('rec1'))).rejects.toThrow('一次最多写 10 条')

    // 不管是点之前就删了，还是正在读飞书的时候删的，都不会建到回收站里去。
    feishu.state.rows.push(row('rec9', `${dayAgo(0)} 21:00 第1条`, '看星星'))
    const gone = { code: 'not_found', message: '项目不存在，可能已经被删除' }
    const { arrived, release } = feishu.hold('search')
    const picking = pick(['rec9', 'rec1'])
    await arrived
    await owner.call(api.trashProject, on(project.id))
    release()
    await expect(picking).rejects.toMatchObject(gone)
    await expect(pick(['rec1'])).rejects.toMatchObject(gone)
    await owner.call(api.restore, { body: { type: 'project', id: project.id } })
    expect(await scripts()).toEqual([])
  })

  it('别人重新读的时候飞书断了、读得慢，先打开的人照样能写', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    later(() => void vi.useRealTimers())
    const { ready, feishu, invite, topics, pick } = await setUp()
    await ready()
    const lin = await invite('小林', 'editor')
    await topics()
    vi.setSystemTime(Date.now() + 5 * 60_000)
    feishu.once('tables', hangsUp)
    await expect(topics(lin)).rejects.toThrow('连不上飞书')
    expect((await pick(['rec1'])).ids).toHaveLength(1)

    const { arrived, release } = feishu.hold('tables')
    const slow = topics(lin)
    await arrived
    expect((await pick(['rec2'])).ids).toHaveLength(1)
    release()
    expect(await slow).toHaveLength(3)
  })

  it('写的是最近读成的那一次；主机重启过，就重新读一遍再写', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    later(() => void vi.useRealTimers())
    const { ready, dataDir, feishu, topics, pick, reads, finished, close, project } = await setUp()
    await ready()
    await topics()
    vi.setSystemTime(Date.now() + 30 * 60_000)
    feishu.state.rows = []
    const { ids } = await pick(['rec1'])
    expect(reads()).toBe(1)
    await finished()
    await close()

    feishu.state.rows = [row('rec9', `${dayAgo(0)} 21:00 第1条`, '**夜**里 <b>看</b>星星', { story: '# 一\n- 二' })]
    const again = await startHost(dataDir)
    await again.enter()
    const made = await again.owner.call(api.writeTopics, { ...on(project.id), body: { topics: ['rec9'], segments: 1 } })
    expect(made.ids).toHaveLength(1)
    expect(made.ids).not.toEqual(ids)
    const { children } = readScriptDoc(onDisk(dataDir, made.ids[0]!).doc)
    const paragraphs = children.filter(({ type }) => type.name === 'paragraph').map(({ textContent }) => textContent)
    // 都当普通文字，里面的 Markdown 和网页代码不起作用。
    expect(paragraphs).toEqual(expect.arrayContaining(['**夜**里 <b>看</b>星星', '小故事：# 一', '- 二']))
  })

  it('有一份没写成，别的照样写；没写成的只告诉能写的人', async () => {
    const { ready, ai, invite, pick, scripts, finished } = await setUp()
    await ready()
    ai.next(refuses(404, { error: { message: '不行' } }))
    await pick(['rec1', 'rec2'])
    expect((await finished()).map((script) => script.ai).sort()).toEqual(['failed', 'idle'])
    const qing = await invite('阿青', 'viewer')
    expect((await scripts(qing)).map((script) => script.ai)).toEqual(['idle', 'idle'])
  })

  it('标题太长就截短，剧本名放得下，不会切开表情', async () => {
    const { ready, feishu, pick, scripts } = await setUp()
    await ready()
    const titles = ['长'.repeat(300), `${'短'.repeat(119)}😀`, `${'巧'.repeat(118)}😀`]
    feishu.state.rows = titles.map((title, i) => row(`rec${i}`, `${dayAgo(0)} 第${i + 1}条`, title))
    await pick(['rec0', 'rec1', 'rec2'])
    expect((await scripts()).map(({ title }) => title).sort()).toEqual(
      ['长'.repeat(120), '短'.repeat(119), titles[2]].sort(),
    )
  })

  it('刚写好的时候去看，剧本列表里不会说写完了，却还是 0 格', async () => {
    slowDatabase()
    const { ready, feishu, pick, scripts } = await setUp()
    await ready()
    const count = 40
    feishu.state.rows = Array.from({ length: count }, (_, i) => row(`rec${i}`, `${dayAgo(0)} 第${i + 1}条`, `第${i}个`))
    for (let i = 0; i < count; i += 1) {
      const { ids } = await pick([`rec${i}`])
      let script: Script | undefined
      do script = (await scripts()).find(({ id }) => id === ids[0])
      while (script!.ai === 'writing')
      expect(script).toMatchObject({ ai: 'idle', segmentCount: 1 })
    }
  })
})
