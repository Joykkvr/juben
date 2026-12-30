import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { api } from '@juben/contract'
import type { ProviderChanges, ProviderInput } from '@juben/contract'
import { expect, it, vi } from 'vitest'
import { DEFAULT_GUIDE } from '../src/ai/guide.ts'
import { keepsSilent, modelOf, providerOf, refuses, says, startFakeAi } from './fake-ai.ts'
import { filesHolding, inLogs, startHost, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { later } from './temporary.ts'

const KEY = 'sk-secret-0123456789'
const aiPatience = { retryMs: [5, 5], silenceMs: 500, tryMs: 300, listMs: 300 }

/** 管理员能做的几件事。 */
function admin(owner: Computer) {
  const on = (id: string) => ({ params: { id } })
  return {
    list: () => owner.call(api.providers),
    routes: () => owner.call(api.modelRoutes),
    settings: () => owner.call(api.aiSettings),
    update: (id: string, body: ProviderChanges) => owner.call(api.updateProvider, { ...on(id), body }),
    remove: (id: string) => owner.call(api.removeProvider, on(id)),
    choices: () => owner.call(api.ai),
  }
}

async function setUp() {
  const [ai, host] = await Promise.all([startFakeAi(), startTeam({ aiPatience })])
  later(ai.close)
  ai.always(says('好'))
  const add = (more: Partial<ProviderInput> = {}) =>
    host.owner.call(api.addProvider, { body: providerOf(ai.url, { key: KEY, ...more }) })
  /** 另一家，在别的地址上。 */
  const another = async () => {
    const other = await startFakeAi()
    later(other.close)
    other.always(says('好'))
    return other
  }
  return { ...host, ...admin(host.owner), ai, add, another, secrets: join(host.dataDir, 'secrets.json') }
}

it('一家都没有的时候：没有能用的模型，写作要求是默认的', async () => {
  const { list, routes, settings, choices } = await setUp()
  expect(await list()).toEqual([])
  expect(await routes()).toEqual([])
  expect(await choices()).toEqual({ isReady: false, model: null, models: [] })
  expect(await settings()).toEqual({ model: null, guide: DEFAULT_GUIDE, isDefaultGuide: true })
})

it('默认的写作要求写到了设计里说的每一条，不带哪一家的角色', () => {
  const rules = ['【角色】', '真人姓名', '品牌名', '节日', '一秒最多 5 个字', '【发布文案】']
  for (const words of rules) expect(DEFAULT_GUIDE).toContain(words)
  // 代码和安装包都是公开的。角色由管理员自己填，一行只写规则，不写「谁：长什么样」。
  expect(DEFAULT_GUIDE.split('\n').filter((line) => /^- [^，。：]{1,8}：/.test(line))).toEqual([])
  // 要能原样存进去再读出来。
  expect(DEFAULT_GUIDE).toBe(DEFAULT_GUIDE.trim())
})

it('加一家：先试着问一句，通了才存；密钥谁都看不到', async () => {
  const { ai, owner, add, list, choices, invite, secrets } = await setUp()
  const added = await add({ key: ` ${KEY}\n`, url: `${ai.url}/`, models: [modelOf('写手'), modelOf('乙')] })
  expect(added).toMatchObject({
    name: '写作接口',
    url: ai.url,
    hasKey: true,
    isOn: true,
    models: [modelOf('写手'), modelOf('乙')],
    lastUsedAt: null,
    fault: null,
  })
  // 有好几个模型，只试第一个。
  expect(ai.asked).toMatchObject([
    { path: '/v1/chat/completions', authorization: `Bearer ${KEY}`, body: { model: '写手', stream: true } },
  ])
  expect(await list()).toEqual([added])
  const everyone = {
    isReady: true,
    model: '写手',
    models: [
      { key: '写手', name: '写手' },
      { key: '乙', name: '乙' },
    ],
  }
  expect(await choices()).toEqual(everyone)
  expect(await (await invite('小周', 'viewer')).call(api.ai)).toEqual(everyone)

  expect(await (await owner.fetch('/api/ai/providers')).text()).not.toContain('sk-')
  expect(readFileSync(secrets, 'utf8')).toContain(KEY)
  if (process.platform !== 'win32') expect(statSync(secrets).mode & 0o777).toBe(0o600)
})

it('不通就说明原因，什么都不存', async () => {
  const { ai, add, list, update, choices } = await setUp()
  ai.next(refuses(401))
  await expect(add()).rejects.toMatchObject({ code: 'invalid', message: 'AI 接口不认这把密钥，请管理员重新填' })
  ai.next(keepsSilent)
  await expect(add()).rejects.toThrow('AI 接口一直没有反应')
  expect(await list()).toEqual([])
  expect((await choices()).isReady).toBe(false)

  const { id } = await add()
  ai.next(refuses(404, { error: { message: '没有这个模型' } }))
  await expect(update(id, { name: '改过', models: [modelOf('别的')] })).rejects.toThrow('AI 接口说：没有这个模型')
  expect(await list()).toMatchObject([{ name: '写作接口', models: [modelOf('写手')] }])
})

it('只改名字、单价、开关不用试；换密钥、加模型、换地址都要试', async () => {
  const { ai, add, update, another } = await setUp()
  const { id } = await add()
  ai.asked.length = 0
  const priced = modelOf('写手', { name: '便宜的', input: 2, output: 8.5 })
  expect(await update(id, { name: '火山', models: [priced] })).toMatchObject({ name: '火山', models: [priced] })
  expect(await update(id, { isOn: false })).toMatchObject({ isOn: false, name: '火山' })
  // 关着的先不试，开的时候也不试，写的时候自然知道。
  await update(id, { models: [priced, modelOf('没试过')] })
  await update(id, { isOn: true })
  expect(ai.asked).toEqual([])

  await update(id, { models: [modelOf('新的'), priced] })
  expect(ai.asked).toMatchObject([{ authorization: `Bearer ${KEY}`, body: { model: '新的' } }])
  await update(id, { key: 'sk-new' })
  expect(ai.asked[1]).toMatchObject({ authorization: 'Bearer sk-new', body: { model: '新的' } })

  const other = await another()
  await expect(update(id, { url: other.url })).rejects.toMatchObject({
    code: 'invalid',
    message: '换了接口地址，要重新填密钥',
  })
  expect(other.asked).toEqual([])
  expect(await update(id, { url: other.url, key: 'sk-other' })).toMatchObject({ url: other.url, hasKey: true })
  expect(other.asked).toMatchObject([{ authorization: 'Bearer sk-other' }])
  // 换回去也要重新填。
  await expect(update(id, { url: ai.url })).rejects.toThrow('换了接口地址，要重新填密钥')
})

it('列出模型、测试连接：用刚填的密钥，没填就用这一家存着的，什么都不存', async () => {
  const { ai, owner, add, another, list } = await setUp()
  const models = (body: { id?: string; url: string; key?: string }) => owner.call(api.aiModels, { body })
  const answer = refuses(200, { data: [{ id: '甲' }, { id: '乙' }] })
  ai.next(answer)
  expect(await models({ url: ai.url, key: 'sk-new' })).toEqual({ models: ['甲', '乙'] })
  await expect(models({ url: ai.url })).rejects.toThrow('请填密钥')
  const { id } = await add()
  ai.next(answer, refuses(404))
  expect(await models({ id, url: ai.url })).toEqual({ models: ['甲', '乙'] })
  await expect(models({ id, url: ai.url })).rejects.toThrow('这个地址上没有 AI 接口')
  expect(ai.asked.map(({ authorization }) => authorization)).toEqual(
    ['sk-new', KEY, KEY, KEY].map((key) => `Bearer ${key}`),
  )

  const test = (body: { id?: string; url: string; key?: string }) =>
    owner.call(api.testProvider, { body: { ...body, model: '写手' } })
  expect((await test({ id, url: ai.url })).ms).toBeLessThan(300)
  ai.next(refuses(402))
  await expect(test({ url: ai.url, key: 'sk-new' })).rejects.toThrow('欠费了')
  expect(ai.asked.at(-1)!.authorization).toBe('Bearer sk-new')
  // 存着的密钥只发给它自己的地址。
  const other = await another()
  for (const ask of [test, models]) {
    await expect(ask({ id, url: other.url })).rejects.toThrow('换了接口地址，要重新填密钥')
  }
  expect(other.asked).toEqual([])
  expect(await list()).toMatchObject([{ id, url: ai.url, fault: null }])
})

it('删掉一家，它的密钥也没了，别家的不动', async () => {
  const { ai, add, list, remove, choices, secrets, another } = await setUp()
  const one = await add()
  const other = await another()
  await add({ name: '另一家', url: other.url, key: 'sk-other', models: [modelOf('乙')] })
  await remove(one.id)
  expect(await list()).toMatchObject([{ name: '另一家', hasKey: true }])
  expect(await choices()).toMatchObject({ model: '乙' })
  expect(readFileSync(secrets, 'utf8')).not.toContain(KEY)
  expect(readFileSync(secrets, 'utf8')).toContain('sk-other')
  await expect(remove(one.id)).rejects.toMatchObject({ code: 'not_found' })
  expect(ai.asked).toHaveLength(1)
})

it('先选好的模型能换；选的那个没有了，就用第一个', async () => {
  const { owner, add, update, choices, settings } = await setUp()
  const save = (model: string) => owner.call(api.updateAiSettings, { body: { model } })
  await expect(save('写手')).rejects.toThrow('没有这个模型')
  const { id } = await add({ models: [modelOf('写手'), modelOf('Vendor/Big-Model')] })
  expect(await settings()).toMatchObject({ model: '写手' })
  expect(await save('big-model')).toMatchObject({ model: 'big-model', isDefaultGuide: true })
  expect(await choices()).toMatchObject({ model: 'big-model', models: [{ key: '写手' }, { name: 'Big-Model' }] })
  await update(id, { models: [modelOf('写手')] })
  expect(await choices()).toMatchObject({ model: '写手' })
})

it('写作要求能改，能恢复成默认的', async () => {
  const { owner, settings } = await setUp()
  const save = (guide: string | null) => owner.call(api.updateAiSettings, { body: { guide } })
  expect(await save(' 多写一点台词 ')).toMatchObject({ guide: '多写一点台词', isDefaultGuide: false })
  expect(await settings()).toMatchObject({ guide: '多写一点台词', isDefaultGuide: false })
  await expect(save('  ')).rejects.toThrow('写作要求不能为空')
  expect(await save(null)).toMatchObject({ guide: DEFAULT_GUIDE, isDefaultGuide: true })
  // 自己改回和默认的一样，也算默认的，以后默认的更新了会跟着变。
  await save('别的')
  expect(await save(`${DEFAULT_GUIDE}\n`)).toMatchObject({ guide: DEFAULT_GUIDE, isDefaultGuide: true })
})

it('只有管理员能看、能改，别人只知道有哪些模型能用', async () => {
  const { ai, computer, invite, add, list } = await setUp()
  const { id } = await add()
  ai.asked.length = 0
  const body = providerOf(ai.url)
  const on = { params: { id } }
  for (const role of ['editor', 'viewer'] as const) {
    const someone = await invite(role === 'editor' ? '小林' : '小周', role)
    expect(await someone.call(api.ai)).toMatchObject({ isReady: true, model: '写手' })
    const tries = [
      () => someone.call(api.aiSettings),
      () => someone.call(api.updateAiSettings, { body: { guide: null } }),
      () => someone.call(api.providers),
      () => someone.call(api.addProvider, { body }),
      () => someone.call(api.updateProvider, { ...on, body: { isOn: false } }),
      () => someone.call(api.removeProvider, on),
      () => someone.call(api.restoreProvider, on),
      () => someone.call(api.aiModels, { body: { url: ai.url, key: KEY } }),
      () => someone.call(api.testProvider, { body: { url: ai.url, key: KEY, model: 'm' } }),
      () => someone.call(api.modelRoutes),
      () => someone.call(api.updateModelRoute, { body: { key: '写手', policy: 'cheap' } }),
    ]
    for (const attempt of tries) await expect(attempt()).rejects.toMatchObject({ code: 'forbidden' })
  }
  await expect(computer().call(api.ai)).rejects.toMatchObject({ code: 'unauthorized' })
  expect(ai.asked).toEqual([])
  expect(await list()).toMatchObject([{ isOn: true }])
})

it('密钥不进数据库、备份和日志，接口的原话里带着也一样', async () => {
  const logs: unknown[][] = []
  for (const name of ['log', 'warn', 'error', 'info'] as const) {
    const spy = vi.spyOn(console, name).mockImplementation((...line) => void logs.push(line))
    later(() => spy.mockRestore())
  }
  const { ai, owner, add, dataDir } = await setUp()
  await add()
  ai.next(refuses(400, { error: { message: `坏了 ${KEY}` } }))
  await expect(add()).rejects.toThrow('AI 接口说：坏了 ***')
  ai.next((response) => response.destroy())
  await expect(add()).rejects.toThrow('连不上 AI 接口')
  await owner.call(api.backUp)
  while ((await owner.call(api.hostStatus)).backup.last === null) await wait(10)

  const holding = (words: string) => filesHolding(dataDir, words)
  expect(holding(ai.url).some((file) => file.endsWith('.db.gz'))).toBe(true)
  expect(holding(KEY)).toEqual([join(dataDir, 'secrets.json')])
  expect(inLogs(logs)).not.toContain(KEY)
})

it('数据库换成旧的以后，密钥不会发到旧地址去，要重新填', async () => {
  const { ai, owner, dataDir, add, update, list, choices, another } = await setUp()
  const old = await another()
  const { id } = await add()
  tamper(dataDir, 'UPDATE providers SET url = ?', old.url)
  expect((await choices()).isReady).toBe(false)
  expect(await list()).toMatchObject([{ url: old.url, hasKey: false }])
  await expect(owner.call(api.aiModels, { body: { id, url: old.url } })).rejects.toThrow('重新填密钥')
  expect(old.asked).toEqual([])
  await update(id, { url: ai.url, key: KEY })
  expect((await choices()).isReady).toBe(true)
  expect(ai.asked).toHaveLength(2)
})

it('密钥文件坏了、没了，就当没有填过，重新填就好', async () => {
  const { add, update, list, choices, secrets } = await setUp()
  const { id } = await add()
  for (const text of ['{坏的', '[]', '{"providers":[]}', `{"providers":{"${id}":{"url":1}}}`, '']) {
    writeFileSync(secrets, text)
    expect(await list(), text).toMatchObject([{ hasKey: false }])
    expect((await choices()).isReady, text).toBe(false)
    await expect(update(id, { models: [modelOf('新的')] })).rejects.toThrow('请填密钥')
    await update(id, { name: '只改名字' })
    await update(id, { key: KEY })
    expect((await choices()).isReady, text).toBe(true)
  }
})

it('主机重新启动以后还在', async () => {
  const { add, list, close, dataDir } = await setUp()
  await add()
  const before = await list()
  await close()
  const host = await startHost(dataDir)
  await host.enter()
  expect(await admin(host.owner).list()).toEqual(before)
  expect(await host.owner.call(api.ai)).toMatchObject({ isReady: true, model: '写手' })
})

it('从只能填一家的 0.4 升上来，那一家和密钥都带过来，不用重新填', async () => {
  const { ai, close, dataDir, secrets } = await setUp()
  await close()
  for (const table of ['ai_uses', 'providers']) tamper(dataDir, `DROP TABLE ${table}`)
  tamper(dataDir, "DELETE FROM _migrations WHERE name = '0008_providers'")
  tamper(dataDir, "INSERT INTO settings VALUES ('ai_url', ?), ('ai_model', 'Vendor/Old-Model')", ai.url)
  const old = JSON.stringify({ ai: { url: ai.url, key: KEY }, feishu: { app: 'x' } })
  writeFileSync(secrets, old)

  const host = await startHost(dataDir)
  await host.enter()
  const { list, update, choices, remove } = admin(host.owner)
  const [first, ...rest] = await list()
  expect(rest).toEqual([])
  expect(first).toMatchObject({
    name: '127.0.0.1',
    url: ai.url,
    hasKey: true,
    isOn: true,
    models: [modelOf('Vendor/Old-Model')],
  })
  expect(await choices()).toEqual({
    isReady: true,
    model: 'old-model',
    models: [{ key: 'old-model', name: 'Old-Model' }],
  })
  // 换回旧版时还要用原来那一项，先留着；换了密钥，或者删掉了，就都没了。
  expect(JSON.parse(readFileSync(secrets, 'utf8'))).toMatchObject(JSON.parse(old) as object)
  await update(first!.id, { key: 'sk-new' })
  expect(readFileSync(secrets, 'utf8')).not.toContain(KEY)
  await remove(first!.id)
  expect(JSON.parse(readFileSync(secrets, 'utf8'))).toEqual({ feishu: { app: 'x' }, providers: {} })
})

it('没有填过接口的 0.4 升上来，还是一家都没有', async () => {
  const { close, dataDir } = await setUp()
  await close()
  for (const table of ['ai_uses', 'providers']) tamper(dataDir, `DROP TABLE ${table}`)
  tamper(dataDir, "DELETE FROM _migrations WHERE name = '0008_providers'")
  const host = await startHost(dataDir)
  await host.enter()
  expect(await admin(host.owner).list()).toEqual([])
})

/** 回答之前先等着，等测试说可以了。 */
function heldAnswer() {
  let release = () => {}
  const isReleased = new Promise<void>((done) => (release = done))
  const answer: ReturnType<typeof says> = async (response, asked) => {
    await isReleased
    await says('好')(response, asked)
  }
  return { answer, release }
}

it('加模型的时候别人换了密钥，说清楚，不算数', async () => {
  const { ai, dataDir, add, update, list } = await setUp()
  const { id } = await add()
  const { answer, release } = heldAnswer()
  ai.next(answer)
  const slow = update(id, { models: [modelOf('写手'), modelOf('新的')] })
  while (ai.asked.length < 2) await wait(5)
  await update(id, { key: 'sk-brand-new' })
  release()
  await expect(slow).rejects.toMatchObject({
    code: 'conflict',
    message: '刚才别人换了密钥，所以没有保存。请看一眼现在填的，再保存一次',
  })
  expect(await list()).toMatchObject([{ hasKey: true, models: [modelOf('写手')] }])
  expect(filesHolding(dataDir, 'sk-brand-new')).toHaveLength(1)
})

it('试的时候别人把这一家删了，说清楚，不留下密钥', async () => {
  const { ai, dataDir, add, update, remove } = await setUp()
  const { id } = await add()
  const { answer, release } = heldAnswer()
  ai.next(answer)
  const slow = update(id, { key: 'sk-brand-new' })
  while (ai.asked.length < 2) await wait(5)
  await remove(id)
  release()
  await expect(slow).rejects.toMatchObject({ code: 'not_found' })
  expect(filesHolding(dataDir, 'sk-brand-new')).toEqual([])
})

it('两个管理员同时换接口，最后是其中一个人的整套，不会混在一起', async () => {
  const { ai, dataDir, add, update, list, another } = await setUp()
  const other = await another()
  const { id } = await add()
  for (let round = 0; round < 10; round += 1) {
    ai.next(async (response, asked) => {
      await wait(round % 3)
      await says('好')(response, asked)
    })
    await Promise.all([update(id, { url: ai.url, key: 'sk-a' }), update(id, { url: other.url, key: 'sk-b' })])
    const [{ url, hasKey } = { url: '', hasKey: false }] = await list()
    expect(hasKey).toBe(true)
    const { providers } = JSON.parse(readFileSync(join(dataDir, 'secrets.json'), 'utf8')) as {
      providers: Record<string, { key: string }>
    }
    expect(providers[id]!.key).toBe(url === ai.url ? 'sk-a' : 'sk-b')
  }
})

it('同一个模型几家都有：排成一条，能排先后、能挑便宜的；关着的不在里面', async () => {
  const { ai, owner, add, update, routes, remove, another } = await setUp()
  const [b, c] = [await another(), await another()]
  const one = await add({ name: '甲', models: [modelOf('Pro/Big', { input: 4, output: 16 }), modelOf('small')] })
  const two = await add({ name: '乙', url: b.url, models: [modelOf('big', { name: '大模型', input: 2, output: 8 })] })
  const three = await add({ name: '丙', url: c.url, models: [modelOf('BIG')] })
  const arrange = (body: { key: string; policy?: 'order' | 'cheap' | 'round_robin'; order?: string[] }) =>
    owner.call(api.updateModelRoute, { body })
  const big = async () => {
    const { members, ...route } = (await routes()).find(({ key }) => key === 'big')!
    return { ...route, members: members.map(({ provider }) => provider) }
  }

  // 没有排过就按加进来的先后。
  expect(await routes()).toEqual([
    {
      key: 'big',
      name: '大模型',
      policy: 'order',
      members: [
        { provider: one.id, model: 'Pro/Big', price: { input: 4, output: 16 }, fault: null },
        { provider: two.id, model: 'big', price: { input: 2, output: 8 }, fault: null },
        // 没有填全单价的，算不出贵不贵。
        { provider: three.id, model: 'BIG', price: null, fault: null },
      ],
      next: one.id,
    },
    {
      key: 'small',
      name: 'small',
      policy: 'order',
      members: [{ provider: one.id, model: 'small', price: null, fault: null }],
      next: one.id,
    },
  ])
  await arrange({ key: 'big', order: [three.id, one.id] })
  expect(await big()).toMatchObject({ next: three.id, members: [three.id, one.id, two.id] })
  // 没有填单价的排在最后。
  await arrange({ key: 'big', policy: 'cheap' })
  expect(await big()).toMatchObject({ policy: 'cheap', next: two.id, members: [two.id, one.id, three.id] })
  // 换个方式再换回来，排好的先后还在。
  await arrange({ key: 'big', policy: 'order' })
  expect(await big()).toMatchObject({ next: three.id, members: [three.id, one.id, two.id] })

  await update(three.id, { isOn: false })
  expect(await big()).toMatchObject({ next: one.id, members: [one.id, two.id] })
  await update(three.id, { isOn: true })
  expect(await big()).toMatchObject({ members: [three.id, one.id, two.id] })
  await remove(three.id)
  expect(await big()).toMatchObject({ members: [one.id, two.id] })
  await expect(arrange({ key: '没有的', policy: 'cheap' })).rejects.toThrow('没有这个模型')
  expect(ai.asked).toHaveLength(1)
})
