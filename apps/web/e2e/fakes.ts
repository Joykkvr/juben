import { api } from '@juben/contract'
import type { Provider } from '@juben/contract'
import { modelOf, providerOf, says, startFakeAi } from '../../server/test/fake-ai.ts'
import type { Answer } from '../../server/test/fake-ai.ts'
import { startFakeFeishu } from '../../server/test/fake-feishu.ts'
import { test as base } from './host.ts'
import type { Host } from './host.ts'

export type FakeAi = Awaited<ReturnType<typeof startFakeAi>>
export type FakeFeishu = Awaited<ReturnType<typeof startFakeFeishu>>

/** 主机问的 AI 和飞书都是假的。 */
export const test = base.extend<{ ai: FakeAi; feishu: FakeFeishu }>({
  // eslint-disable-next-line no-empty-pattern
  ai: async ({}, use) => {
    const ai = await startFakeAi()
    await use(ai)
    await ai.close()
  },
  // eslint-disable-next-line no-empty-pattern
  feishu: async ({}, use) => {
    const feishu = await startFakeFeishu()
    await use(feishu)
    await feishu.close()
  },
  env: async ({ feishu }, use) =>
    use({ FAKE_FEISHU: feishu.url, NODE_OPTIONS: `--import ${new URL('divert.ts', import.meta.url)}` }),
})

export const KEY = 'sk-very-secret-key'

/** AI 写好的，每格两镜。 */
export const written = (segments: number) =>
  JSON.stringify({
    segments: Array.from({ length: segments }, (_, i) => ({
      title: `厨房 · 第${i + 1}段`,
      shots: [
        {
          size: '中景',
          seconds: 2,
          visual: `小兔子拆第${i + 1}个`,
          camera: '推近',
          angle: '平视',
          look: '侧光',
          sound: '撕胶带',
          dialogue: [],
        },
        { size: '近景', seconds: 4, visual: '滚出来', camera: '固定', sound: '噗', dialogue: ['小汤圆：到了叫我。'] },
      ],
    })),
    post: { title: '好运到了', body: '明年请多关照。', tags: ['清河小馆'] },
  })

/** 管理员已经加好一家供应商，下一次问就交回写好的两格。 */
export async function addAi(host: Host, ai: FakeAi, models = [modelOf('写手')]): Promise<Provider> {
  const { call } = await host.owner()
  ai.always(says('好'))
  const provider = await call(api.addProvider, { body: providerOf(ai.url, { key: KEY, models }) })
  ai.always(says(written(2)))
  return provider
}

/** 等测试说可以了再答。 */
export function held(answer: Answer) {
  let release = () => {}
  const isReleased = new Promise<void>((done) => (release = done))
  const slowly: Answer = async (response, asked) => {
    await isReleased
    await answer(response, asked)
  }
  return { answer: slowly, release: () => release() }
}
