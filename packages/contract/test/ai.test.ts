import { describe, expect, it } from 'vitest'
import { aiGuide, aiKey, aiUrl, api, serverMessageSchema } from '../src/index.ts'

const problem = (schema: typeof aiUrl | typeof aiKey, value: string) =>
  schema.safeParse(value).error?.issues[0]?.message ?? null

describe('接口地址', () => {
  it('整理成一样的写法：去掉空格、结尾的斜杠，和多抄的那一截', () => {
    for (const [typed, kept] of [
      ['  https://api.example.com/v1/  ', 'https://api.example.com/v1'],
      ['https://api.example.com/v1/chat/completions', 'https://api.example.com/v1'],
      ['https://api.example.com/v1/models/', 'https://api.example.com/v1'],
      ['https://api.example.com', 'https://api.example.com'],
      ['HTTPS://API.Example.com:8443/V1', 'https://api.example.com:8443/V1'],
      ['http://192.168.1.10:5180/gateway/v1/openai', 'http://192.168.1.10:5180/gateway/v1/openai'],
    ]) {
      expect(aiUrl.parse(typed)).toBe(kept)
    }
  })

  it('http 只能用在公司内网', () => {
    const inside = ['127.0.0.1', 'localhost', '10.0.0.8', '172.16.0.1', '172.31.255.1', '192.168.1.10', '169.254.3.4']
    const names = ['studio-mac', 'studio-mac.local', '[::1]', '[fe80::1]', '[fd12:3456::1]']
    for (const host of [...inside, ...names]) expect(problem(aiUrl, `http://${host}:5180/v1`), host).toBeNull()

    const outside = ['api.example.com', '8.8.8.8', '172.32.0.1', '192.169.1.1', '11.0.0.1', '[2001:db8::1]']
    // 看着像内网，其实是别人的网站。
    const tricks = ['192.168.1.10.example.com', 'local.example.com', '10.example.com', '134744072']
    for (const host of [...outside, ...tricks]) {
      expect(problem(aiUrl, `http://${host}/v1`), host).toBe(
        '外网的接口地址要以 https:// 开头，不然密钥会在路上被别人看到',
      )
      expect(problem(aiUrl, `https://${host}/v1`), host).toBeNull()
    }
  })

  it('写错的说清楚哪里不对', () => {
    expect(problem(aiUrl, ' ')).toBe('接口地址不能为空')
    for (const typed of [
      'api.example.com/v1',
      '192.168.1.10:5180/v1',
      'ftp://a.com',
      'file:///etc/passwd',
      'http：//a',
    ]) {
      expect(problem(aiUrl, typed), typed).toBe('接口地址要以 http:// 或 https:// 开头')
    }
    for (const typed of ['https://a:b@api.example.com/v1', 'https://api.example.com/v1?key=1', 'https://a.com/v1#x']) {
      expect(problem(aiUrl, typed), typed).toBe('接口地址里不能带账号密码、? 和 #')
    }
  })
})

it('密钥里不能有空格、换行和中文，发请求时带不上', () => {
  expect(aiKey.parse(' sk-test_123=\n')).toBe('sk-test_123=')
  for (const typed of ['sk 123', 'sk-1\n23', '密钥', 'sk-12３']) {
    expect(problem(aiKey, typed), typed).toBe('密钥里不能有空格、换行和中文，请重新复制')
  }
  expect(problem(aiKey, ' ')).toBe('密钥不能为空')
})

it('写作要求可以改，也可以恢复默认，不能清空', () => {
  const { body } = api.updateAiSettings
  expect(body.parse({ guide: null })).toEqual({ guide: null })
  expect(body.safeParse({ guide: '  ' }).success).toBe(false)
  expect(aiGuide.parse(' 少写一点 ')).toBe('少写一点')
})

it('一次写 1 到 6 格，补充要求可以是空的', () => {
  const { body } = api.writeStoryboard
  expect(body.parse({ segments: 2, note: ' 要下雪 ' })).toEqual({ segments: 2, note: '要下雪' })
  expect(body.parse({ segments: 6, note: '' })).toEqual({ segments: 6, note: '' })
  for (const segments of [0, 7, 1.5]) expect(body.safeParse({ segments, note: '' }).success, `${segments}`).toBe(false)
  expect(body.safeParse({ segments: 2, note: '字'.repeat(501) }).success).toBe(false)
})

it('剧本的状态里说清楚 AI 在不在写', () => {
  const state = { t: 'state', canEdit: true, status: 'draft', title: '甲', defaultTarget: 15, version: '1', format: 1 }
  for (const ai of [
    { state: 'idle' },
    { state: 'writing', by: '小林' },
    { state: 'failed', reason: '连不上', at: '2026-12-30T01:00:00.000Z' },
  ]) {
    expect(serverMessageSchema.parse({ ...state, ai })).toMatchObject({ ai })
  }
  expect(serverMessageSchema.safeParse(state).success).toBe(false)
})
