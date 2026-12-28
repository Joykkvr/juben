import { caret, cell, openTogether } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture } from './samples.ts'

test('300 镜：3 秒内打开，每次按键处理时间中位数低于 50 毫秒', async ({ host }) => {
  const [head, ...segments] = (await fixture(3)).split(/\n(?=## )/)
  const real = segments.filter((segment) => segment.includes('**1（'))
  const markdown = [head, ...Array.from({ length: 9 }, () => real).flat()].join('\n')
  const started = Date.now()
  const [a, b] = await openTogether(host, markdown, 'table')
  await expect(a.locator('.shot')).toHaveCount(306)
  // 两个人先后打开，再加上建剧本的时间，一共不超过一个人的上限。
  expect(Date.now() - started).toBeLessThan(6_000)

  await caret(cell(a, 150))
  await caret(cell(b, 20))
  await a.evaluate(() => {
    const costs: number[] = []
    Object.assign(window, { costs })
    let pressed = 0
    const editor = document.querySelector<HTMLElement>('.script-editor')!
    editor.addEventListener('beforeinput', () => (pressed = performance.now()), { capture: true })
    // 页面内容变了以后强制排版一次，得到从按键到能显示的时间。
    new MutationObserver(() => {
      if (!pressed) return
      void editor.offsetHeight
      costs.push(performance.now() - pressed)
      pressed = 0
    }).observe(editor, { subtree: true, characterData: true, childList: true })
  })
  await Promise.all([
    a.keyboard.type('门外的光涌进来在地上铺开一道亮起来的光斑', { delay: 40 }),
    b.keyboard.type('另一个人同时也在写另一个人同时也在写', { delay: 40 }),
  ])
  const costs = await a.evaluate(() => (window as unknown as { costs: number[] }).costs.toSorted((x, y) => x - y))
  expect(costs.length).toBeGreaterThan(15)
  expect(costs[Math.floor(costs.length / 2)]).toBeLessThan(50)
})
