import { setTimeout as wait } from 'node:timers/promises'
import { Connection } from '@hocuspocus/server'
import { api } from '@juben/contract'
import type { AiState, ProviderChanges } from '@juben/contract'
import { buildOutline, partsOf, readScriptDoc, textOf } from '@juben/script'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Y from 'yjs'
import type { Patience } from '../src/ai/client.ts'
import { keepsSilent, modelOf, providerOf, refuses, says, startFakeAi } from './fake-ai.ts'
import type { Answer } from './fake-ai.ts'
import { onDisk, slowDatabase, startHost, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { open, until } from './peer.ts'
import type { Peer } from './peer.ts'
import { later } from './temporary.ts'

const STORY = '小兔子趴在台面上拆快递，云朵翻了个身，掉出一个小汤圆。'
const aiPatience = { retryMs: [5, 5], silenceMs: 5_000, totalMs: 20_000 }
const on = (id: string) => ({ params: { id } })

/** 假的 AI 写出来的一份，每格两镜，时长故意不对。 */
const written = (segments: number, words = '拆纸箱') =>
  JSON.stringify({
    segments: Array.from({ length: segments }, (_, i) => ({
      title: `厨房 · 第${i + 1}段`,
      shots: [
        {
          size: '中景',
          seconds: 2,
          visual: `小兔子${words}`,
          camera: '推近',
          angle: '平视',
          look: '侧光',
          sound: '撕胶带',
          dialogue: [],
        },
        {
          size: '近景',
          seconds: 2,
          visual: '小汤圆滚出来',
          camera: '固定',
          sound: '噗',
          dialogue: ['小汤圆：到了叫我。'],
        },
      ],
    })),
    post: { title: '好运到了', body: '明年请多关照。', tags: ['清河小馆', '小汤圆'] },
  })

/** 等测试说可以了再答。 */
function held(answer: Answer) {
  let release = () => {}
  const isReleased = new Promise<void>((done) => (release = done))
  const slowly: Answer = async (response, asked) => {
    await isReleased
    await answer(response, asked)
  }
  return { answer: slowly, release }
}

async function setUp(story = STORY, patience: Partial<Patience> = aiPatience) {
  const [ai, host] = await Promise.all([startFakeAi(), startTeam({ aiPatience: patience })])
  later(ai.close)
  ai.always(says('好'))
  await host.owner.call(api.addProvider, { body: providerOf(ai.url) })
  ai.asked.length = 0
  ai.always(says(written(2)))
  const script = await host.write('小熊拆快递', story)
  const start = (who: Computer = host.owner, id = script.id, body = { segments: 2, note: '' }) =>
    who.call(api.writeStoryboard, { ...on(id), body })
  const versions = async (id = script.id) =>
    (await host.owner.call(api.history, on(id))).filter((item) => item.type === 'version')
  return { ...host, ai, script, start, versions }
}

/** 主机先后告诉过这个窗口的 AI 状态，连着重复的只算一次。 */
const statesOf = ({ messages }: Peer): AiState[] =>
  messages
    .flatMap((message) => (message.t === 'state' ? [message.ai] : []))
    .filter(({ state }, i, all) => state !== all[i - 1]?.state)
const stateOf = (peer: Peer): AiState | undefined => statesOf(peer).at(-1)
const isIn = (state: AiState['state'], ...peers: Peer[]) =>
  until(() => peers.every((peer) => stateOf(peer)?.state === state), `AI 的状态变成 ${state}`)
/** 等到第几次写完，不管写成没有，返回最后怎么样。 */
async function ended(peer: Peer, times = 1): Promise<AiState> {
  const ends = () => statesOf(peer).filter((_, i, all) => all[i - 1]?.state === 'writing')
  await until(() => ends().length >= times, `第 ${times} 次写完`)
  return ends()[times - 1]!
}
const reasonOf = (state: AiState | undefined) => (state?.state === 'failed' ? state.reason : state?.state)

const names = (doc: Y.Doc) => readScriptDoc(doc).children.map((node) => [node.type.name, node.textContent])
const json = (doc: Y.Doc) => readScriptDoc(doc).toJSON() as unknown

beforeEach(() => {
  const quiet = vi.spyOn(console, 'log').mockImplementation(() => {})
  later(() => quiet.mockRestore())
})

describe('正常写完', () => {
  it('马上返回，开着的人都看到谁让它在写；写好后文案和分镜自己出现，合计正好', async () => {
    const { ai, owner, invite, script, start } = await setUp()
    const held2 = held(says(...written(2).match(/.{1,7}/gs)!))
    ai.next(held2.answer)
    const lin = await invite('小林', 'editor')
    const [a, b] = [await open(owner, script.id).ready(), await open(lin, script.id).ready()]
    expect(stateOf(a)).toEqual({ state: 'idle' })

    expect(await start(lin)).toEqual({ id: script.id })
    await isIn('writing', a, b)
    expect(stateOf(a)).toEqual({ state: 'writing', by: '小林' })
    // 后来才打开的人也看得到。
    const late = await open(await invite('阿青', 'viewer'), script.id).ready()
    expect(stateOf(late)).toEqual({ state: 'writing', by: '小林' })

    held2.release()
    await isIn('idle', a, b, late)
    for (const peer of [a, b, late]) await until(() => peer.text.includes('第2段'), '收到写好的内容')
    expect(names(a.doc)).toEqual([
      ['paragraph', STORY],
      ['heading', '发布文案'],
      ['paragraph', '好运到了'],
      ['paragraph', '明年请多关照。'],
      ['paragraph', '#清河小馆 #小汤圆'],
      ['segment', 'A · 厨房 · 第1段'],
      ['shot', '小兔子拆纸箱推近平视侧光撕胶带'],
      ['shot', '小汤圆滚出来固定噗小汤圆：到了叫我。'],
      ['segment', 'B · 厨房 · 第2段'],
      ['shot', '小兔子拆纸箱推近平视侧光撕胶带'],
      ['shot', '小汤圆滚出来固定噗小汤圆：到了叫我。'],
    ])
    expect(buildOutline(readScriptDoc(a.doc), 15).segments.map(({ totalTenths }) => totalTenths)).toEqual([150, 150])
    await a.saved()
    expect(await owner.call(api.script, on(script.id))).toMatchObject({
      updatedBy: '小林',
      shotCount: 4,
      segmentCount: 2,
    })
  })

  it('没有人开着也写得进去，存进硬盘', async () => {
    const { dataDir, script, start, versions } = await setUp()
    await start()
    while ((await versions()).length < 3) await wait(20)
    expect(onDisk(dataDir, script.id).shotCount).toBe(4)
  })

  it('前后各存一个版本，能退回到写之前', async () => {
    const { owner, invite, script, start, versions } = await setUp()
    const peer = await open(owner, script.id).ready()
    const before = json(peer.doc)
    await start(await invite('小林', 'editor'))
    expect(await ended(peer)).toMatchObject({ state: 'idle' })
    const [draft, previous] = await versions()
    expect(draft).toMatchObject({ kind: 'manual', name: 'AI 写的原稿', by: '小林' })
    expect(previous).toMatchObject({ kind: 'auto', name: 'AI 写之前', by: '小林' })
    await until(() => peer.last('history') !== undefined, '通知有新版本')

    const contentOf = async (id: string) => (await owner.call(api.version, on(id))).doc as unknown
    await until(() => peer.text.includes('第2段'), '收到写好的内容')
    expect(await contentOf(draft!.id)).toEqual(json(peer.doc))
    expect(await contentOf(previous!.id)).toEqual(before)
    await owner.call(api.restoreVersion, on(previous!.id))
    await until(() => !peer.text.includes('第2段'), '退回到写之前')
    expect(json(peer.doc)).toEqual(before)
  })

  it('写好时说出 AI 写的第一格是哪个，原来就有的空格子不算', async () => {
    const { owner, script, start } = await setUp(`${STORY}\n\n## A · 空着的`)
    const peer = await open(owner, script.id).ready()
    await start()
    const end = await ended(peer)
    await until(() => peer.text.includes('第2段'), '收到写好的内容')
    const segments = readScriptDoc(peer.doc).children.filter(({ type }) => type.name === 'segment')
    expect(segments.map(({ textContent }) => textContent)).toEqual([
      'A · 空着的',
      'B · 厨房 · 第1段',
      'C · 厨房 · 第2段',
    ])
    expect(end).toEqual({ state: 'idle', first: segments[1]!.attrs.id as string })
  })

  it('写好的那一刻有人正在打字，「AI 写之前」也一个字不少', async () => {
    slowDatabase()
    const { ai, owner, start, versions, write } = await setUp()
    // 要刚好在存版本的那几毫秒里打字才试得出来，所以多试几份。
    for (let round = 0; round < 12; round += 1) {
      const { id } = await write(`第 ${round} 份`, STORY)
      const peer = await open(owner, id).ready()
      const { answer, release } = held(says(written(2)))
      ai.next(answer)
      await start(owner, id)
      release()
      for (let i = 0; stateOf(peer)?.state !== 'idle' || i < 3; i += 1) {
        peer.type(0, `${i % 10}`)
        await wait(20)
      }
      const [draft, previous] = await versions(id)
      const storyIn = async ({ id }: { id: string }) =>
        /小汤圆。\d+/.exec(JSON.stringify((await owner.call(api.version, on(id))).doc))![0]
      expect(await storyIn(previous!)).toBe(await storyIn(draft!))
      peer.provider.destroy()
    }
  }, 20_000)

  it('等的时候接着改小故事，一个字都不丢；关掉页面也照样写', async () => {
    const { ai, owner, invite, script, start } = await setUp()
    const lin = await invite('小林', 'editor')
    const [a, b] = [await open(owner, script.id).ready(), await open(lin, script.id).ready()]
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start(lin)
    await isIn('writing', a)
    b.provider.destroy()
    a.type(0, '还下着雪。')
    release()
    for (let i = 0; stateOf(a)!.state === 'writing'; i += 1) {
      a.type(0, `${i % 10}`)
      await wait(3)
    }
    a.type(0, '完')
    await a.saved()
    const [first] = names(a.doc)
    expect(first![1]).toMatch(/^小兔子趴在.*还下着雪。\d*完$/)
    expect(a.text).toContain('第2段')
  })

  it('发给 AI 的只有写作要求、剧本名、小故事和补充要求', async () => {
    const { ai, owner, invite, script, start, write } = await setUp(`### 选题\n\n${STORY}\n\n## 发布文案\n\n旧文案`)
    await write('别的剧本', '不能发出去的内容')
    await owner.call(api.updateAiSettings, { body: { guide: '每一格都要下雪' } })
    ai.always(says(written(3)))
    const id = '0123456789abcdef'
    await owner.call(api.createComment, { ...on(script.id), body: { id, blockId: id, quote: '', body: '评论内容' } })
    const { id: target } = await start(await invite('小林', 'editor'), script.id, { segments: 3, note: '要有烟花' })
    await until(() => ai.asked.length === 1, '问 AI')
    const { model, messages } = ai.asked[0]!.body!
    const sent = messages.map(({ content }) => content).join('\n')
    expect(model).toBe('写手')
    for (const words of ['每一格都要下雪', '正好 3 格', '小熊拆快递', '选题', STORY, '要有烟花']) {
      expect(sent, words).toContain(words)
    }
    for (const words of ['不能发出去的内容', '别的剧本', '评论内容', '小林', '老张', '旧文案', '第 2 版', target]) {
      expect(sent, words).not.toContain(words)
    }
  })

  it('写的时候改了目标时长，按改过的凑', async () => {
    const { ai, owner, script, start } = await setUp()
    const peer = await open(owner, script.id).ready()
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start()
    await owner.call(api.updateScript, { ...on(script.id), body: { defaultTarget: 20 } })
    release()
    await until(() => peer.text.includes('第2段'), '写好')
    expect(buildOutline(readScriptDoc(peer.doc), 20).segments.map(({ status }) => status)).toEqual(['ok', 'ok'])
  })
})

describe('格式不对', () => {
  it('说清楚哪里不对，让它改一次；改好了就放进去', async () => {
    const { ai, owner, script, start } = await setUp()
    const peer = await open(owner, script.id).ready()
    ai.next(says(`好的：${written(1)}`), says(written(2)))
    await start()
    await until(() => peer.text.includes('第2段'), '写好')
    expect(ai.asked).toHaveLength(2)
    const again = ai.asked[1]!.body!.messages
    expect(again.map(({ role }) => role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(again.slice(0, 2)).toEqual(ai.asked[0]!.body!.messages)
    expect(again[3]!.content).toContain('segments：要正好 2 格，现在是 1 格')
  })

  it('改了还不对就算了，剧本和版本都不变', async () => {
    const { ai, owner, script, start, versions } = await setUp()
    const peer = await open(owner, script.id).ready()
    const before = [json(peer.doc), await versions()]
    ai.always(says('我不会写'))
    await start()
    expect(reasonOf(await ended(peer))).toBe('AI 写得不完整，没有放进剧本。可以再试一次，或者换个模型')
    expect(ai.asked).toHaveLength(2)
    expect([json(peer.doc), await versions()]).toEqual(before)
  })
})

describe('有好几家供应商', () => {
  const PRICE = { input: 2, output: 8 }
  /** 甲就是 setUp 里加的那一家，再加一家乙，两家都有「写手」。 */
  async function setUpTwo() {
    const host = await setUp()
    const { ai, owner } = host
    const other = await startFakeAi()
    later(other.close)
    other.always(says(written(2)))
    const [first] = await owner.call(api.providers)
    const change = (id: string, body: ProviderChanges) => owner.call(api.updateProvider, { params: { id }, body })
    await change(first!.id, { name: '甲', models: [modelOf('写手', PRICE)] })
    const second = await owner.call(api.addProvider, {
      body: providerOf(other.url, { name: '乙', models: [modelOf('Vendor/写手', { input: 1, output: 1 })] }),
    })
    ai.asked.length = 0
    other.asked.length = 0
    const providers = () => owner.call(api.providers)
    const routes = () => owner.call(api.modelRoutes)
    let round = 0
    /** 再写一份，返回最后怎么样。 */
    const again = async (body: { model?: string } = {}) => {
      const { id } = await host.write(`第 ${(round += 1)} 份`, STORY)
      const peer = await open(owner, id).ready()
      await owner.call(api.writeStoryboard, { ...on(id), body: { segments: 2, note: '', ...body } })
      const end = await ended(peer)
      peer.provider.destroy()
      return end
    }
    return { ...host, other, first: first!, second, change, providers, routes, again }
  }

  it('先用的那家欠费了，自己换一家写完；以后先用别家，充了值点恢复就回来', async () => {
    const { ai, owner, other, first, second, providers, routes, again } = await setUpTwo()
    ai.next(refuses(403, { error: { code: 'AccountOverdueError', message: '账号 sk-test 欠费' } }))
    expect(await again()).toMatchObject({ state: 'idle' })
    expect([ai.asked.length, other.asked.length]).toEqual([1, 1])
    expect(other.asked[0]!.body!.model).toBe('Vendor/写手')
    const fault = {
      kind: 'balance',
      reason: 'AI 接口的账号欠费了，请管理员去充值（接口说：账号 *** 欠费）',
      at: expect.any(String) as string,
    }
    expect(await providers()).toMatchObject([
      { fault, lastUsedAt: null },
      { fault: null, lastUsedAt: expect.any(String) as string },
    ])
    expect(await routes()).toMatchObject([
      { next: second.id, members: [{ provider: first.id, fault }, { fault: null }] },
    ])

    await again()
    expect([ai.asked.length, other.asked.length]).toEqual([1, 2])
    await owner.call(api.restoreProvider, { params: { id: first.id } })
    await again()
    expect([ai.asked.length, other.asked.length]).toEqual([2, 2])
    expect(await routes()).toMatchObject([{ next: first.id }])
  })

  it('别家都不行时，有毛病的那家也会再问一次；写成了就说明好了', async () => {
    const { ai, other, first, providers, routes, again } = await setUpTwo()
    const unpaid = refuses(402)
    ai.next(unpaid)
    await again()
    other.next(unpaid)
    expect(await again()).toMatchObject({ state: 'idle' })
    expect(await providers()).toMatchObject([{ fault: null }, { fault: { kind: 'balance' } }])

    ai.next(refuses(401))
    other.next(unpaid)
    expect(reasonOf(await again())).toBe(
      '2 家都没有写成。甲：AI 接口不认这把密钥，请管理员重新填；乙：AI 接口的账号欠费了，请管理员去充值',
    )
    expect(await routes()).toMatchObject([{ next: null }])
    // 都有毛病也照样能写，说不定已经充了值。
    expect(await again()).toMatchObject({ state: 'idle' })
    expect(await routes()).toMatchObject([{ next: first.id }])
  })

  it('太忙、断线的换一家，但不算有毛病；写了一半断的不换', async () => {
    const { ai, other, providers, again } = await setUpTwo()
    ai.next(refuses(429))
    await again()
    expect([ai.asked.length, other.asked.length]).toEqual([1, 1])
    ai.next((response) => {
      response.write('data: {"choices":[{"delta":{"content":"写到一半"}}]}\n\n')
      setTimeout(() => response.destroy(), 20)
    })
    expect(await again()).toMatchObject({ state: 'failed' })
    expect([ai.asked.length, other.asked.length]).toEqual([2, 1])
    expect(await providers()).toMatchObject([{ fault: null }, { fault: null }])
  })

  it('写得不对要改的时候，接着问刚才写的那一家', async () => {
    const { ai, other, again } = await setUpTwo()
    ai.next(refuses(503))
    other.next(says('我不会写'))
    expect(await again()).toMatchObject({ state: 'idle' })
    expect([ai.asked.length, other.asked.length]).toEqual([1, 2])
    expect(other.asked[1]!.body!.messages).toHaveLength(4)
  })

  it('能换成挑便宜的、轮流用', async () => {
    const { ai, owner, other, first, second, routes, again } = await setUpTwo()
    const arrange = (policy: 'cheap' | 'round_robin') =>
      owner.call(api.updateModelRoute, { body: { key: '写手', policy } })
    await arrange('cheap')
    await again()
    expect([ai.asked.length, other.asked.length]).toEqual([0, 1])
    await arrange('round_robin')
    const turns: (string | null)[] = []
    for (let i = 0; i < 4; i += 1) {
      turns.push((await routes())[0]!.next)
      await again()
    }
    expect(new Set(turns)).toEqual(new Set([first.id, second.id]))
    expect(turns[0]).toBe(turns[2])
    expect(turns[1]).toBe(turns[3])
    expect([ai.asked.length, other.asked.length]).toEqual([2, 3])
  })

  it('能另外选一个模型；选的那个用不了，马上说清楚，不去问', async () => {
    const { ai, change, first, other, again } = await setUpTwo()
    await change(first.id, { models: [modelOf('写手', PRICE), modelOf('大师')] })
    ai.asked.length = 0
    await again({ model: '大师' })
    expect(ai.asked.map(({ body }) => body!.model)).toEqual(['大师'])
    await expect(again({ model: '没有的' })).rejects.toMatchObject({
      code: 'invalid',
      message: '这个模型现在用不了，请换一个',
    })
    expect(ai.asked).toHaveLength(1)
    expect(other.asked).toEqual([])
  })
})

describe('没写成', () => {
  it('把原因告诉开着的编辑和管理员，剧本不变；再写一次就好了', async () => {
    const { ai, owner, invite, script, start } = await setUp()
    const peer = await open(owner, script.id).ready()
    const viewer = await open(await invite('阿青', 'viewer'), script.id).ready()
    const before = json(peer.doc)
    ai.next(refuses(401))
    await start()
    const failed = await ended(peer)
    expect(failed).toEqual({
      state: 'failed',
      reason: 'AI 接口不认这把密钥，请管理员重新填',
      at: expect.any(String) as string,
    })
    expect(json(peer.doc)).toEqual(before)
    const late = await open(owner, script.id).ready()
    expect(stateOf(late)).toEqual(failed)
    // 原因里有接口的原话，只能看的人不用知道。
    expect(await ended(viewer)).toEqual({ state: 'idle' })

    await start()
    await until(() => peer.text.includes('第2段'), '写好')
    expect(await ended(peer, 2)).toMatchObject({ state: 'idle' })
    expect(await ended(late)).toMatchObject({ state: 'idle' })
  })

  it('告诉窗口「正在写」时出了错，照样写完，以后还能再写', async () => {
    const { owner, script, start, versions } = await setUp()
    const peer = await open(owner, script.id).ready()
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    later(() => quiet.mockRestore())
    const send = vi.spyOn(Connection.prototype, 'sendStateless').mockImplementationOnce(() => {
      throw new Error('坏了')
    })
    later(() => send.mockRestore())
    await start()
    await until(() => peer.text.includes('第2段'), '写好')
    while ((await versions()).length < 3) await wait(20)
    expect((await start()).id).not.toBe(script.id)
  })

  it('交回来的内容太长就不要，也不再问一次', async () => {
    const { ai, owner, script, start } = await setUp()
    const peer = await open(owner, script.id).ready()
    const { segments, post } = JSON.parse(written(2)) as { segments: { shots: object[] }[]; post: object }
    const shot = { ...segments[0]!.shots[0], visual: '长'.repeat(2_000), sound: '长'.repeat(2_000) }
    ai.always(says(JSON.stringify({ segments: segments.map(() => ({ shots: Array(20).fill(shot) })), post })))
    // 20 万字以内的照常放进去。
    await start()
    expect(await ended(peer)).toMatchObject({ state: 'idle' })
    ai.asked.length = 0
    const long = { ...shot, camera: '长'.repeat(2_000) }
    ai.always(says(JSON.stringify({ segments: segments.map(() => ({ shots: Array(20).fill(long) })), post })))
    const { id } = await start()
    const again = await open(owner, id).ready()
    await until(() => stateOf(again)?.state !== 'writing', '写完')
    expect(reasonOf(stateOf(again))).toBe('AI 接口交回来的内容太长了，没有放进剧本')
    expect(ai.asked).toHaveLength(1)
  })

  it.each([
    ['批准', '剧本已经批准了，AI 写的没有放进去。要用的话，退回草稿再写一次'],
    ['删除', '剧本已经删除，或者点「AI 写分镜」的人已经停用，写的没有放进去'],
    ['停用点的人', '剧本已经删除，或者点「AI 写分镜」的人已经停用，写的没有放进去'],
    ['把点的人改成只读', '点「AI 写分镜」的人现在只能看，写的没有放进去'],
  ])('写到一半%s，没有放进去，说明原因', async (what, reason) => {
    const log = vi.mocked(console.log)
    const { ai, owner, invite, script, start, versions } = await setUp()
    const lin = await invite('小林', 'editor')
    const { id: linId } = (await owner.call(api.members)).find(({ name }) => name === '小林')!
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start(lin)
    const change = (body: object) => owner.call(api.updateMember, { ...on(linId), body })
    if (what === '批准') {
      await owner.call(api.submitScript, on(script.id))
      await owner.call(api.approveScript, on(script.id))
    } else if (what === '删除') await owner.call(api.trashScript, on(script.id))
    else await change(what === '停用点的人' ? { disabled: true } : { role: 'viewer' })
    const before = await versions().catch(() => null)
    release()
    await until(() => log.mock.calls.length === 1, '这次写作结束')
    // 删除的要恢复以后才打得开。
    if (what === '删除') await owner.call(api.restore, { body: { type: 'script', id: script.id } })
    const peer = await open(owner, script.id).ready()
    expect(reasonOf(stateOf(peer))).toBe(reason)
    expect(names(peer.doc)).toEqual([['paragraph', STORY]])
    if (before) expect(await versions()).toEqual(before)
  })

  it('写到一半剧本彻底删除了，主机不受影响', async () => {
    const { ai, owner, script, start, write } = await setUp()
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start()
    await owner.call(api.trashScript, on(script.id))
    await owner.call(api.purge, { body: { type: 'script', id: script.id } })
    release()
    await wait(200)
    const other = await write('另一份', STORY)
    const peer = await open(owner, other.id).ready()
    await start(owner, other.id)
    await until(() => peer.text.includes('第2段'), '写好')
  })

  it('写之前的版本存不下，就不放进去', async () => {
    const { owner, dataDir, script, start } = await setUp()
    const peer = await open(owner, script.id).ready()
    tamper(dataDir, "CREATE TRIGGER t BEFORE INSERT ON versions BEGIN SELECT RAISE(ABORT, '硬盘满了'); END")
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    later(() => quiet.mockRestore())
    await start()
    expect(reasonOf(await ended(peer))).toBe('主机出错了，AI 写的没有放进剧本。可以再试一次')
    expect(names(peer.doc)).toEqual([['paragraph', STORY]])
  })

  it('放进去以后版本没存下，不说没写成，等人离开时自动存一个', async () => {
    const { owner, dataDir, script, start, versions } = await setUp()
    const peer = await open(owner, script.id).ready()
    const condition = "WHEN NEW.kind = 'manual'"
    tamper(dataDir, `CREATE TRIGGER t BEFORE INSERT ON versions ${condition} BEGIN SELECT RAISE(ABORT, '坏了'); END`)
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    later(() => quiet.mockRestore())
    await start()
    expect(await ended(peer)).toMatchObject({ state: 'idle' })
    await until(() => peer.text.includes('第2段'), '写好')
    expect((await versions())[0]).toMatchObject({ kind: 'auto', name: 'AI 写之前' })
    peer.provider.destroy()
    while ((await versions()).length < 3) await wait(20)
    expect((await versions())[0]).toMatchObject({ kind: 'auto', name: null })
  })

  it('没有人开着时写好，硬盘却写不进去：留在内存里接着重试，不说没写成', async () => {
    const { owner, dataDir, script, start } = await setUp()
    tamper(dataDir, "CREATE TRIGGER t BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, '坏了'); END")
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    later(() => quiet.mockRestore())
    await start()
    await until(() => vi.mocked(console.log).mock.calls.length === 1, '这次写作结束')
    const peer = await open(owner, script.id).ready()
    expect(stateOf(peer)).toMatchObject({ state: 'idle' })
    expect(peer.text).toContain('第2段')
    expect(onDisk(dataDir, script.id).shotCount).toBe(0)
    tamper(dataDir, 'DROP TRIGGER t')
    peer.type(0, '再写一点')
    await peer.saved()
    expect(onDisk(dataDir, script.id).shotCount).toBe(4)
  }, 20_000)
})

describe('不能写的时候当场说明，不去问 AI', () => {
  it('没有小故事、太长、已批准、没填接口、只读、没有这份剧本', async () => {
    const { ai, owner, invite, script, start, write } = await setUp()
    const refuse = async (id: string, message: string, who = owner) =>
      await expect(start(who, id), message).rejects.toThrow(message)
    const none = '没有找到小故事。先把它写在剧本开头，再让 AI 写分镜'
    await refuse((await write('空白')).id, none)
    await refuse((await write('只有分镜', '## A · 室内\n\n**1（2.0s）** 门开了。\n\n后面的说明')).id, none)
    await refuse((await write('只有文案', '## 发布文案\n\n正文')).id, none)
    await refuse((await write('太长', '长'.repeat(20_001))).id, '第一格前面的文字最多 2 万字，现在太长了')
    await refuse('0123456789abcdef', '剧本不存在')
    await refuse(script.id, '你的身份不能做这个操作', await invite('小周', 'viewer'))
    await owner.call(api.submitScript, on(script.id))
    await owner.call(api.approveScript, on(script.id))
    await refuse(script.id, '已批准的剧本要先退回草稿才能让 AI 写分镜')
    expect(ai.asked).toEqual([])

    const bare = await startTeam()
    const { id } = await bare.write('没填接口', STORY)
    await expect(bare.owner.call(api.writeStoryboard, { ...on(id), body: { segments: 2, note: '' } })).rejects.toThrow(
      '还没有能用的文字 AI 接口，请管理员到「设置」的「供应商」里加一家',
    )
  })

  it('两个人同时点，只写一次，后点的人看到是谁先点的', async () => {
    slowDatabase()
    const { ai, owner, invite, script, start } = await setUp()
    const lin = await invite('小林', 'editor')
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    const peer = await open(owner, script.id).ready()
    const results = await Promise.allSettled([start(lin), start(owner), start(lin), start(owner)])
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    await isIn('writing', peer)
    const { by } = stateOf(peer) as { by: string }
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toMatchObject({ code: 'conflict', message: `${by}已经让 AI 在写了，等写好再说` })
      }
    }
    release()
    await until(() => peer.text.includes('第2段'), '写好')
    expect(ai.asked).toHaveLength(1)
  })
})

describe('再写一版', () => {
  it('已经有分镜的另建一份，只带小故事，原来的一字不变', async () => {
    const { owner, script, start, project, versions } = await setUp()
    const peer = await open(owner, script.id).ready()
    await start()
    await until(() => peer.text.includes('第2段'), '写好')
    await peer.saved()
    const before = [json(peer.doc), await versions(), (await owner.call(api.script, on(script.id))).updatedAt]

    const { id } = await start()
    expect(id).not.toBe(script.id)
    const second = await open(owner, id).ready()
    await until(() => second.text.includes('第2段'), '写好第 2 版')
    expect(names(second.doc)).toEqual(names(peer.doc))
    expect(await versions(id)).toMatchObject([{ name: 'AI 写的原稿' }, { name: 'AI 写之前' }])
    expect([json(peer.doc), await versions(), (await owner.call(api.script, on(script.id))).updatedAt]).toEqual(before)
    expect(stateOf(peer)).toMatchObject({ state: 'idle' })

    // 从哪一版再写，都接着往后数。
    await start(owner, id)
    await start(owner, script.id)
    const titles = (await owner.call(api.scripts, on(project.id))).map(({ title }) => title)
    expect(titles.sort()).toEqual(['小熊拆快递', '小熊拆快递 第 2 版', '小熊拆快递 第 3 版', '小熊拆快递 第 4 版'])
  })

  it('同时再写几版，名字不重复；太长的名字截短；目标时长跟着原来的', async () => {
    slowDatabase()
    const { owner, start, project, write } = await setUp()
    // 截到的地方正好是半个表情，那半个也不要。
    const long = `${'长'.repeat(109)}😀${'长'.repeat(8)}`
    const { id } = await write(long, `每格默认时长：20 秒\n\n${STORY}\n\n## 发布文案\n\n旧的文案`)
    const made = await Promise.all([1, 2, 3].map(() => start(owner, id)))
    expect(new Set(made.map((one) => one.id)).size).toBe(3)
    const scripts = (await owner.call(api.scripts, on(project.id))).filter(({ title }) => / 第 \d 版$/.test(title))
    expect(scripts.map(({ title }) => title).sort()).toEqual([2, 3, 4].map((n) => `${'长'.repeat(109)} 第 ${n} 版`))
    const source = await owner.call(api.script, on(id))
    for (const script of scripts) {
      expect(script.title.length).toBeLessThanOrEqual(120)
      expect(script.defaultTarget).toBe(source.defaultTarget)
    }
    const peer = await open(owner, made[0]!.id).ready()
    await until(() => peer.text.includes('第2段'), '写好')
    expect(textOf(partsOf(readScriptDoc(peer.doc)).story)).toContain(STORY)
    expect(peer.text).not.toContain('旧的文案')
  })
})

describe('主机这边', () => {
  it('同时最多写 3 份，多的排队，都会写完', async () => {
    const { ai, owner, start, write } = await setUp()
    let [now, most] = [0, 0]
    ai.always(async (response, asked) => {
      now += 1
      most = Math.max(most, now)
      await wait(40)
      await says(written(2))(response, asked)
      now -= 1
    })
    const scripts = await Promise.all(Array.from({ length: 7 }, (_, i) => write(`第${i}份`, STORY)))
    const peers = await Promise.all(scripts.map(({ id }) => open(owner, id).ready()))
    await Promise.all(scripts.map(({ id }) => start(owner, id)))
    for (const peer of peers) {
      expect(await ended(peer)).toMatchObject({ state: 'idle' })
      await until(() => peer.text.includes('第2段'), '写好')
    }
    expect(most).toBe(3)
  })

  it.each(['批准', '删除'])('排队的时候%s了，轮到时直接说明，不去问 AI', async (what) => {
    const { ai, owner, invite, script, start, write } = await setUp()
    const peer = await open(await invite('小林', 'editor'), script.id).ready()
    const { answer, release } = held(says(written(2)))
    ai.always(answer)
    const ahead = await Promise.all(['乙', '丙', '丁'].map((title) => write(title, STORY)))
    for (const { id } of ahead) await start(owner, id)
    await until(() => ai.asked.length === 3, '三份在写')
    await start()
    if (what === '批准') {
      await owner.call(api.submitScript, on(script.id))
      await owner.call(api.approveScript, on(script.id))
    } else await owner.call(api.trashScript, on(script.id))
    release()
    const lines = () => vi.mocked(console.log).mock.calls.map(String)
    await until(() => lines().some((line) => line.includes(script.id)), '轮到')
    if (what === '批准') expect(reasonOf(await ended(peer))).toContain('剧本已经批准了')
    await until(() => lines().length === 4, '都写完')
    expect(ai.asked).toHaveLength(3)
  })

  it('写太久就停下，排队的时间不算', async () => {
    const { ai, owner, start, write } = await setUp(STORY, { ...aiPatience, totalMs: 400 })
    const scripts = await Promise.all(['甲', '乙', '丙', '丁'].map((title) => write(title, STORY)))
    const peers = await Promise.all(scripts.map(({ id }) => open(owner, id).ready()))
    ai.next(keepsSilent, keepsSilent, keepsSilent)
    ai.always(async (response, asked) => {
      await wait(200)
      await says(written(2))(response, asked)
    })
    for (const { id } of scripts) await start(owner, id)
    const ends = await Promise.all(peers.map((peer) => ended(peer)))
    const slow = 'AI 写了太久还没写完，先停下了。可以再试一次'
    expect(ends.map(reasonOf)).toEqual([slow, slow, slow, 'idle'])
  })

  it('退出时马上停，不留尾巴；重新打开后小故事还在，能再写', async () => {
    const { ai, owner, dataDir, close, start, write, script } = await setUp()
    ai.always(keepsSilent)
    const scripts = [script, ...(await Promise.all(['乙', '丙', '丁', '戊'].map((title) => write(title, STORY))))]
    await Promise.all(scripts.map(({ id }) => start(owner, id)))
    await until(() => ai.asked.length === 3, '三份在写，两份在排队')
    const at = Date.now()
    await close()
    expect(Date.now() - at).toBeLessThan(2_000)
    await wait(50)
    expect(ai.asked.map(({ isClosed }) => isClosed)).toEqual([true, true, true])

    const again = await startHost(dataDir, { aiPatience })
    await again.enter()
    ai.always(says(written(2)))
    const peer = await open(again.owner, script.id).ready()
    expect(stateOf(peer)).toEqual({ state: 'idle' })
    expect(names(peer.doc)).toEqual([['paragraph', STORY]])
    await again.owner.call(api.writeStoryboard, { ...on(script.id), body: { segments: 2, note: '' } })
    await until(() => peer.text.includes('第2段'), '写好')
  })

  it('日志只写哪份剧本、多久、哪类错误，不写内容', async () => {
    const lines: string[] = []
    for (const name of ['log', 'error', 'warn'] as const) {
      const spy = vi.spyOn(console, name).mockImplementation((...line: unknown[]) => {
        lines.push(
          line.map((one) => (one instanceof Error ? `${one.stack} ${JSON.stringify(one)}` : String(one))).join(' '),
        )
      })
      later(() => spy.mockRestore())
    }
    const { ai, owner, dataDir, script, start } = await setUp()
    const peer = await open(owner, script.id).ready()
    const write = async (times: number, ...answers: Answer[]) => {
      ai.next(...answers)
      await start()
      return (await ended(peer, times)).state
    }
    expect(await write(1, refuses(404, { error: { message: `内容不对：${STORY}` } }))).toBe('failed')
    expect(await write(2, says('机密台词'), says('{"机密台词":'))).toBe('failed')
    tamper(dataDir, "CREATE TRIGGER t BEFORE INSERT ON versions BEGIN SELECT RAISE(ABORT, '坏了'); END")
    expect(await write(3)).toBe('failed')
    tamper(dataDir, 'DROP TRIGGER t')
    expect(await write(4)).toBe('idle')

    const mine = lines.filter((line) => line.includes('AI 写分镜'))
    expect(mine.map((line) => line.split('\n')[0]!.replace(/，用了 \d+ 秒.*$/, ''))).toEqual(
      [
        '没写成（missing）',
        '写得不对（没有找到 JSON）',
        '写得不对（没有找到 JSON）',
        '没写成（format）',
        '没写成',
        '写好了',
      ].map((what) => `[AI 写分镜 ${script.id}] ${what}`),
    )
    for (const words of ['小兔子', '机密台词', '小汤圆', 'sk-test']) expect(lines.join('\n')).not.toContain(words)
  })

  it('正好在批准的那一刻写好，要么放进去了再批准，要么没放进去，不会改到已批准的', async () => {
    slowDatabase()
    const { ai, owner, start, write } = await setUp()
    const outcomes = new Set<string>()
    const round = async (offset: number) => {
      const { id } = await write(`差 ${offset} 毫秒`, STORY)
      const { answer, release } = held(says(written(1)))
      ai.next(answer)
      await start(owner, id, { segments: 1, note: '' })
      await owner.call(api.submitScript, on(id))
      const peer = await open(owner, id).ready()
      await Promise.all([
        wait(Math.max(0, -offset)).then(release),
        wait(Math.max(0, offset)).then(() => owner.call(api.approveScript, on(id))),
      ])
      const end = await ended(peer)
      const [approval] = (await owner.call(api.history, on(id))).filter(
        (item) => item.type === 'version' && item.kind === 'approval',
      )
      const approved = (await owner.call(api.version, on(approval!.id))).doc as unknown
      await until(() => JSON.stringify(json(peer.doc)) === JSON.stringify(approved), '看到的和批准的一样')
      outcomes.add(`${end.state} ${peer.text.includes('第1段')}`)
      peer.provider.destroy()
    }
    for (let offset = -24; offset <= 24; offset += 3) await round(offset)
    expect([...outcomes].sort()).toEqual(['failed false', 'idle true'])
  }, 20_000)
})
