import { describe, expect, it } from 'vitest'
import { gatewayUrl, aiUrl, isForWriting, modelKey, presetOf, PRESETS, providerInput } from '../src/index.ts'

describe('预设', () => {
  it('地址都是整理好的写法，认得出是自己那一家', () => {
    expect(new Set(PRESETS.map(({ id }) => id)).size).toBe(PRESETS.length)
    for (const preset of PRESETS.filter(({ url }) => url)) {
      expect(aiUrl.parse(preset.url), preset.name).toBe(preset.url)
      expect(presetOf(preset.url), preset.name).toBe(preset)
    }
  })

  it('按网站认：别的地区、多一截路径也算；公司里的 Atelier 看路径；别的认不出来', () => {
    expect(presetOf('https://ark.cn-shanghai.volces.com/api/v3')?.id).toBe('volcengine')
    expect(presetOf('http://192.168.1.10:5180/gateway/v1/openai')?.id).toBe('atelier')
    for (const url of ['https://api.example.com/v1', 'http://192.168.1.10:8000/v1', 'https://deepseek.com.cn/v1', '']) {
      expect(presetOf(url), url).toBeNull()
    }
  })
})

it('同一个模型，各家写法不一样也认得出', () => {
  for (const id of ['DeepSeek-V4-Pro', 'deepseek/deepseek-v4-pro', 'Pro/deepseek-ai/DeepSeek-V4-Pro']) {
    expect(modelKey(id)).toBe('deepseek-v4-pro')
  }
  expect(modelKey('deepseek-v4')).not.toBe(modelKey('deepseek-v4-pro'))
})

it('画图、做视频、配音的模型先收起来，写文字的都留着', () => {
  const writing = [
    'deepseek-v4-pro-260813',
    'doubao-seed-1-6-251015',
    'gpt-5.2',
    'claude-opus-5-6',
    'gemini-3-pro-preview',
    'qwen-plus',
    'kimi-k2-turbo-preview',
    'glm-4.6',
    'MiniMax-M2',
    'moonshotai/Kimi-K2-Instruct',
    'sorabian-7b',
  ]
  const others = [
    'doubao-seedream-4-0-250828',
    'doubao-seedance-1-0-pro',
    'gpt-image-1',
    'dall-e-3',
    'gemini-2.5-flash-image',
    'black-forest-labs/FLUX.1-dev',
    'Wan-AI/Wan2.2-T2V-A14B',
    'sora-2',
    'veo-3.1-generate',
    'text-embedding-3-small',
    'BAAI/bge-reranker-v2-m3',
    'gpt-4o-mini-tts',
    'whisper-1',
    'qwen-image-edit',
    'omni-moderation-latest',
  ]
  expect(writing.filter((id) => !isForWriting(id))).toEqual([])
  expect(others.filter(isForWriting)).toEqual([])
})

it('存一家之前核对：至少一个模型，编号不能重复，单价可以不填', () => {
  const problem = (models: unknown) =>
    providerInput.safeParse({ name: '甲', url: 'https://api.example.com/v1', key: 'sk', models }).error?.issues[0]
      ?.message
  const model = { id: 'm', name: '', input: null, output: null }
  expect(problem([model])).toBeUndefined()
  expect(problem([])).toBe('至少选一个模型')
  expect(problem([model, { ...model, name: '另一个' }])).toBe('有两个模型的编号一样')
  expect(problem([{ ...model, input: -1 }])).toBe('单价不能是负的')
  expect(problem([{ ...model, input: Number.NaN }])).toBe('单价要填数字')
})

describe('Atelier 网关的地址', () => {
  it('Atelier 给的只有 IP 和端口，后面那一截自己补上；补好了的、不像地址的不动', () => {
    const full = 'http://192.168.0.8:5180/gateway/v1/openai'
    for (const typed of [
      'http://192.168.0.8:5180',
      ' http://192.168.0.8:5180/ ',
      '192.168.0.8:5180',
      'http://192.168.0.8:5180/gateway/v1',
      'http://192.168.0.8:5180/gateway/v1/',
      full,
    ])
      expect(gatewayUrl(typed), typed).toBe(full)
    for (const typed of ['', 'http://', '还没有填', 'http://192.168.0.8:5180/别的'])
      expect(gatewayUrl(typed)).toBe(typed)
  })
})
