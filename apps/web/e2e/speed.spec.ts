import { api } from '@juben/contract'
import { newId } from '@juben/script'
import type { Page } from '@playwright/test'
import { caret, cell, openScript } from './editor.ts'
import type { Person } from './host.ts'
import { expect, test } from './host.ts'
import { fixture } from './samples.ts'

/** 办公电脑上的标准。GitHub 的机器只有两个核，还同时跑着主机、两个页面和测试程序，所以放宽。 */
const MAX_KEY_MS = process.env.CI ? 100 : 50
const MAX_OPEN_MS = process.env.CI ? 6_000 : 3_000

/** 每一镜都写一条评论。 */
async function commentAll({ call }: Person, id: string): Promise<void> {
  const [first] = await call(api.history, { params: { id } })
  const { doc } = await call(api.version, { params: { id: first!.id } })
  for (const { type, attrs } of doc.content as { type: string; attrs: { id: string } }[]) {
    if (type !== 'shot') continue
    const body = { id: newId(), blockId: attrs.id, quote: '', body: '这里再想想' }
    await call(api.createComment, { params: { id }, body })
  }
}

/** 两个人同时打字，第一个人每次按键到画出来要多少毫秒，从小到大。等屏幕刷新的时间也算在里面，最多 17 毫秒。 */
async function typeTogether(a: Page, b: Page): Promise<number[]> {
  await caret(cell(a, 150))
  await caret(cell(b, 20))
  await a.evaluate(() => {
    const costs: number[] = []
    Object.assign(window, { costs })
    const onInput = () => {
      const pressed = performance.now()
      // 画之前会先跑这里；这里再发的消息，要等画完才收到。
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => costs.push(performance.now() - pressed)
        port2.postMessage(null)
      })
    }
    document.querySelector('.script-editor')!.addEventListener('beforeinput', onInput, { capture: true })
  })
  await Promise.all([
    a.keyboard.type('门外的光涌进来在地上铺开一道亮起来的光斑', { delay: 40 }),
    b.keyboard.type('另一个人同时也在写另一个人同时也在写', { delay: 40 }),
  ])
  return a.evaluate(() => (window as unknown as { costs: number[] }).costs.toSorted((x, y) => x - y))
}

test('300 镜，每镜都有评论：3 秒内打开，每次按键处理时间中位数低于 50 毫秒', async ({ host }) => {
  const [head, ...segments] = (await fixture(3)).split(/\n(?=## )/)
  const real = segments.filter((segment) => segment.includes('**1（'))
  const id = await host.script([head, ...Array.from({ length: 9 }, () => real).flat()].join('\n'))
  const people = [await host.owner(), await host.member('小林')] as const
  await commentAll(people[0], id)

  const [a, b] = [people[0].page, people[1].page]
  const started = Date.now()
  await Promise.all([a, b].map((page) => openScript(page, id, 'table')))
  await expect(a.locator('.shot')).toHaveCount(306)
  await expect(a.locator('.shot .comment-mark')).toHaveCount(306)
  // 两个人同时打开，一共不超过一个人的上限。
  expect(Date.now() - started).toBeLessThan(MAX_OPEN_MS)

  const check = async () => {
    const costs = await typeTogether(a, b)
    expect(costs.length).toBeGreaterThan(15)
    expect(costs[Math.floor(costs.length / 2)]).toBeLessThan(MAX_KEY_MS)
  }
  await check()
  // 右边列着 306 条评论时也一样。
  await a.getByRole('button', { name: '评论 306' }).click()
  await expect(a.getByRole('complementary', { name: '评论' }).getByRole('article')).toHaveCount(306)
  await check()
})
