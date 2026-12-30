import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { api } from '@juben/contract'
import { expect, it, vi } from 'vitest'
import { DEFAULT_GUIDE } from '../src/ai/guide.ts'
import { keepsSilent, refuses, says, startFakeAi } from './fake-ai.ts'
import { filesHolding, inLogs, startHost, startTeam, tamper } from './harness.ts'
import type { Computer } from './harness.ts'
import { later } from './temporary.ts'

const KEY = 'sk-secret-0123456789'
const aiPatience = { retryMs: [5, 5], silenceMs: 500, tryMs: 300, listMs: 300 }

async function setUp() {
  const [ai, host] = await Promise.all([startFakeAi(), startTeam({ aiPatience })])
  later(ai.close)
  ai.always(says('好'))
  const fill = (key: string | undefined = KEY, url = ai.url, model = '写手') =>
    host.owner.call(api.updateAiSettings, { body: { connection: { url, model, ...(key ? { key } : {}) } } })
  const settings = () => host.owner.call(api.aiSettings)
  const isReady = async (computer: Computer = host.owner) => (await computer.call(api.ai)).isReady
  return { ...host, ai, fill, settings, isReady, secrets: join(host.dataDir, 'secrets.json') }
}

it('还没填的时候：没填好，写作要求是默认的', async () => {
  const { settings, isReady } = await setUp()
  expect(await isReady()).toBe(false)
  expect(await settings()).toEqual({ url: '', model: '', hasKey: false, guide: DEFAULT_GUIDE, isDefaultGuide: true })
})

it('默认的写作要求写到了设计里说的每一条，不带哪一家的角色', () => {
  const rules = ['【角色】', '真人姓名', '品牌名', '节日', '一秒最多 5 个字', '【发布文案】']
  for (const words of rules) expect(DEFAULT_GUIDE).toContain(words)
  // 代码和安装包都是公开的。角色由管理员自己填，一行只写规则，不写「谁：长什么样」。
  expect(DEFAULT_GUIDE.split('\n').filter((line) => /^- [^，。：]{1,8}：/.test(line))).toEqual([])
  // 要能原样存进去再读出来。
  expect(DEFAULT_GUIDE).toBe(DEFAULT_GUIDE.trim())
})

it('填好接口：先试着问一句，通了才存；密钥谁都看不到', async () => {
  const { ai, owner, fill, settings, isReady, invite, secrets } = await setUp()
  expect(await fill(` ${KEY}\n`, `${ai.url}/`)).toMatchObject({ url: ai.url, model: '写手', hasKey: true })
  expect(ai.asked).toMatchObject([
    { path: '/v1/chat/completions', authorization: `Bearer ${KEY}`, body: { model: '写手', stream: true } },
  ])
  expect(await isReady(await invite('小周', 'viewer'))).toBe(true)

  expect(JSON.stringify(await settings())).not.toContain('sk-')
  expect(await (await owner.fetch('/api/ai/settings')).text()).not.toContain('sk-')
  expect(readFileSync(secrets, 'utf8')).toContain(KEY)
  if (process.platform !== 'win32') expect(statSync(secrets).mode & 0o777).toBe(0o600)
})

it('不通就说明原因，什么都不存', async () => {
  const { ai, fill, settings, isReady } = await setUp()
  ai.next(refuses(401))
  await expect(fill()).rejects.toMatchObject({ code: 'invalid', message: 'AI 接口不认这把密钥，请管理员重新填' })
  ai.next(keepsSilent)
  await expect(fill()).rejects.toThrow('AI 接口一直没有反应')
  expect(await isReady()).toBe(false)
  expect(await settings()).toMatchObject({ url: '', hasKey: false })

  await fill()
  ai.next(refuses(404, { error: { message: '没有这个模型' } }))
  await expect(fill(undefined, ai.url, '别的')).rejects.toThrow('AI 接口说：没有这个模型')
  expect(await settings()).toMatchObject({ model: '写手', hasKey: true })
})

it('只换模型不用重新填密钥；换了地址就要，旧密钥不会发到新地址', async () => {
  const { ai, owner, fill, settings } = await setUp()
  const other = await startFakeAi(says('好'))
  later(other.close)
  await expect(fill('')).rejects.toThrow('请填密钥')
  await fill()
  await fill(undefined, ai.url, '新模型')
  expect(ai.asked.at(-1)).toMatchObject({ authorization: `Bearer ${KEY}`, body: { model: '新模型' } })

  const again = '换了接口地址，要重新填密钥'
  await expect(fill('', other.url)).rejects.toMatchObject({ code: 'invalid', message: again })
  await expect(owner.call(api.aiModels, { body: { url: other.url } })).rejects.toThrow(again)
  expect(other.asked).toEqual([])
  expect(await settings()).toMatchObject({ url: ai.url, model: '新模型' })

  await fill('sk-other', other.url)
  expect(other.asked).toMatchObject([{ authorization: 'Bearer sk-other' }])
  // 换回去也要重新填。
  await expect(fill('')).rejects.toThrow(again)
})

it('列出模型：用刚填的密钥，没填就用存着的', async () => {
  const { ai, owner, fill } = await setUp()
  const list = refuses(200, { data: [{ id: '甲' }, { id: '乙' }] })
  ai.next(list)
  expect(await owner.call(api.aiModels, { body: { url: ai.url, key: 'sk-new' } })).toEqual({ models: ['甲', '乙'] })
  await fill()
  ai.next(list, refuses(404))
  expect(await owner.call(api.aiModels, { body: { url: ai.url } })).toEqual({ models: ['甲', '乙'] })
  expect(ai.asked.map(({ authorization }) => authorization)).toEqual(['sk-new', KEY, KEY].map((key) => `Bearer ${key}`))
  await expect(owner.call(api.aiModels, { body: { url: ai.url } })).rejects.toThrow('这个地址上没有 AI 接口')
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

it('只有管理员能看、能改，别人只知道填好了没有', async () => {
  const { ai, computer, invite, isReady } = await setUp()
  for (const role of ['editor', 'viewer'] as const) {
    const someone = await invite(role === 'editor' ? '小林' : '小周', role)
    expect(await isReady(someone)).toBe(false)
    await expect(someone.call(api.aiSettings)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(someone.call(api.aiModels, { body: { url: ai.url, key: KEY } })).rejects.toMatchObject({
      code: 'forbidden',
    })
    await expect(someone.call(api.updateAiSettings, { body: { guide: null } })).rejects.toMatchObject({
      code: 'forbidden',
    })
  }
  await expect(computer().call(api.ai)).rejects.toMatchObject({ code: 'unauthorized' })
  expect(ai.asked).toEqual([])
})

it('密钥不进数据库、备份和日志，接口的原话里带着也一样', async () => {
  const logs: unknown[][] = []
  for (const name of ['log', 'warn', 'error', 'info'] as const) {
    const spy = vi.spyOn(console, name).mockImplementation((...line) => void logs.push(line))
    later(() => spy.mockRestore())
  }
  const { ai, owner, fill, dataDir } = await setUp()
  await fill()
  ai.next(refuses(400, { error: { message: `坏了 ${KEY}` } }))
  await expect(fill()).rejects.toThrow('AI 接口说：坏了 ***')
  ai.next((response) => response.destroy())
  await expect(fill()).rejects.toThrow('连不上 AI 接口')
  await owner.call(api.backUp)
  while ((await owner.call(api.hostStatus)).backup.last === null) await wait(10)

  const holding = (words: string) => filesHolding(dataDir, words)
  expect(holding(ai.url).some((file) => file.endsWith('.db.gz'))).toBe(true)
  expect(holding(KEY)).toEqual([join(dataDir, 'secrets.json')])
  expect(inLogs(logs)).not.toContain(KEY)
})

it('数据库换成旧的以后，密钥不会发到旧地址去，要重新填', async () => {
  const { ai, owner, dataDir, fill, settings, isReady } = await setUp()
  const old = await startFakeAi(says('好'))
  later(old.close)
  await fill()
  tamper(dataDir, "UPDATE settings SET value = ? WHERE key = 'ai_url'", old.url)
  expect(await isReady()).toBe(false)
  expect(await settings()).toMatchObject({ url: old.url, model: '写手', hasKey: false })
  await expect(owner.call(api.aiModels, { body: { url: old.url } })).rejects.toThrow('重新填密钥')
  expect(old.asked).toEqual([])
  await fill()
  expect(await isReady()).toBe(true)
  expect(ai.asked).toHaveLength(2)
})

it('密钥文件坏了、没了，就当没有填过，重新填就好', async () => {
  const { fill, isReady, secrets } = await setUp()
  await fill()
  for (const text of ['{坏的', '[]', '{"ai":{"url":1}}', '']) {
    writeFileSync(secrets, text)
    expect(await isReady(), text).toBe(false)
    await fill()
    expect(await isReady(), text).toBe(true)
  }
})

it('主机重新启动以后还在', async () => {
  const { ai, fill, close, dataDir } = await setUp()
  await fill()
  await close()
  const host = await startHost(dataDir)
  await host.enter()
  expect(await host.owner.call(api.ai)).toEqual({ isReady: true })
  expect(await host.owner.call(api.aiSettings)).toMatchObject({ url: ai.url, model: '写手', hasKey: true })
})

it('只换模型的时候别人换了密钥，旧密钥不会把新的冲掉', async () => {
  const { ai, dataDir, fill, isReady, settings } = await setUp()
  await fill()
  let release = () => {}
  const isReleased = new Promise<void>((done) => (release = done))
  ai.next(async (response, asked) => {
    await isReleased
    await says('好')(response, asked)
  })
  const slow = fill('', ai.url, '新模型')
  while (ai.asked.length < 2) await wait(5)
  await fill('sk-brand-new')
  release()
  await expect(slow).rejects.toMatchObject({
    code: 'conflict',
    message: '刚才别人换了密钥，所以没有保存。请看一眼现在填的，再保存一次',
  })
  expect(await settings()).toMatchObject({ model: '写手', hasKey: true })
  expect(filesHolding(dataDir, 'sk-brand-new')).toHaveLength(1)
  expect(await isReady()).toBe(true)
  await fill('', ai.url, '新模型')
  expect(ai.asked.at(-1)!.authorization).toBe('Bearer sk-brand-new')
})

it('两个管理员同时保存，最后是其中一个人的整套，不会混在一起', async () => {
  const { ai, dataDir, fill, isReady, settings } = await setUp()
  const other = await startFakeAi()
  later(other.close)
  for (let round = 0; round < 10; round += 1) {
    const slow = async (response: Parameters<ReturnType<typeof says>>[0]) => {
      await wait(round % 3)
      await says('好')(response, ai.asked[0]!)
    }
    ai.next(slow)
    other.next(says('好'))
    await Promise.all([fill('sk-a', ai.url, 'a'), fill('sk-b', other.url, 'b')])
    expect(await isReady()).toBe(true)
    const { url, model } = await settings()
    const { ai: secret } = JSON.parse(readFileSync(join(dataDir, 'secrets.json'), 'utf8')) as { ai: { key: string } }
    expect([url, model, secret.key]).toEqual(model === 'a' ? [ai.url, 'a', 'sk-a'] : [other.url, 'b', 'sk-b'])
  }
})
