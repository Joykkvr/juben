import type { Page } from '@playwright/test'
import { caret, cell, dragShot, openScript, openTogether, same, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture, small } from './samples.ts'

/** 现在光标在第几镜的哪一项。 */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const active = document.activeElement!
    if (!active.matches('.script-editor'))
      return `${active.closest('.shot')!.getAttribute('data-no')} ${active.ariaLabel}`
    const field =
      getSelection()!.anchorNode!.parentElement!.closest<HTMLElement>('p') ??
      (getSelection()!.anchorNode as HTMLElement)
    return `${field.closest('.shot')!.getAttribute('data-no')} ${field.dataset.kind}`
  })

test('Tab 按列走，走完到下一镜；Shift + Tab 走回来', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  await caret(cell(page, 1))
  const first = ['visual', 'camera', 'angle', 'look', 'sound', 'note'].map((kind) => `1 ${kind}`)
  const path = [...first, '2 景别', '2 时长，秒', '2 visual', '2 camera']
  for (const step of path.slice(1)) {
    await page.keyboard.press('Tab')
    await expect.poll(() => focused(page)).toBe(step)
  }
  for (const step of path.toReversed().slice(1)) {
    await page.keyboard.press('Shift+Tab')
    await expect.poll(() => focused(page)).toBe(step)
  }
  // 在时长里直接打数字，离开后生效。
  for (let i = 0; i < path.indexOf('2 时长，秒'); i += 1) await page.keyboard.press('Tab')
  await page.keyboard.type('4.5')
  await page.keyboard.press('Tab')
  await expect(page.locator('.segment-total')).toHaveText('合计 7.5 /')
})

test('超过四行先收起，光标进去自动展开，也可以点「展开」', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(3)), 'table')
  const height = async (no: number) => (await shotAt(page, no).boundingBox())!.height
  const closed = await height(3)
  await shotAt(page, 3).locator('.shot-expand').click()
  await expect.poll(() => height(3)).toBeGreaterThan(closed + 20)
  await shotAt(page, 3).locator('.shot-expand').click()
  await expect.poll(() => height(3)).toBe(closed)
  await cell(page, 3).click()
  await expect.poll(() => height(3)).toBeGreaterThan(closed + 20)
  await cell(page, 2).click()
  await expect.poll(() => height(3)).toBe(closed)
})

test('点空白单元格就能写；列可以开关，对白有内容才显示', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  await expect(shotAt(page, 1).locator('[data-cell=dialogue]')).toBeHidden()
  await page.getByRole('button', { name: '列', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: '对白' }).click()
  await page.keyboard.press('Escape')
  await shotAt(page, 1).locator('[data-cell=dialogue]').click()
  await page.keyboard.type('走吧')
  expect(await textOf(cell(page, 1, 'dialogue'))).toBe('走吧')
  await expect(page.locator('.shot')).toHaveCount(2)
})

test('以前的剧本也有镜头角度、光影这两列：点空白就能写，别人马上看到；不要的列能关掉', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'), 'table')
  for (const [kind, words] of [
    ['angle', '俯拍'],
    ['look', '清晨侧光，暖黄色调'],
  ] as const) {
    await shotAt(a, 1).locator(`[data-cell=${kind}]`).click()
    await a.keyboard.type(words)
    await expect.poll(() => textOf(cell(b, 1, kind))).toBe(words)
  }
  const head = (name: string) => a.locator('[data-scroller]').getByText(name, { exact: true })
  for (const [name, kind] of [
    ['镜头角度', 'angle'],
    ['光影/滤镜/风格', 'look'],
  ] as const) {
    await expect(head(name)).toBeVisible()
    await a.getByRole('button', { name: '列', exact: true }).click()
    await a.getByRole('menuitemcheckbox', { name }).click()
    await a.keyboard.press('Escape')
    await expect(head(name)).toHaveCount(0)
    await expect(cell(a, 1, kind)).toBeHidden()
    // 只影响自己这台电脑。
    await expect(cell(b, 1, kind)).toBeVisible()
  }
})

test('窗口再窄，列名也写得下、和下面每一行对得齐；放不下时横着滚', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(`${small('甲')}\n对白：走吧`), 'table')
  const kinds = ['visual', 'camera', 'angle', 'look', 'sound', 'dialogue', 'note']
  const names = ['画面', '镜头', '镜头角度', '光影/滤镜/风格', '音效', '对白', '备注']
  const measure = () =>
    page.locator('[data-scroller]').evaluate((scroller) => {
      const heads = [...scroller.firstElementChild!.children].slice(-7) as HTMLElement[]
      const cells = [...scroller.querySelectorAll<HTMLElement>('.shot [data-cell]')]
      const left = (element: HTMLElement) => Math.round(element.getBoundingClientRect().left)
      return {
        names: heads.map((head) => head.textContent),
        kinds: cells.map((cell) => cell.dataset.cell),
        offset: heads.map((head, i) => left(head) - left(cells[i]!)),
        cut: heads.filter((head) => head.scrollWidth > head.clientWidth).map((head) => head.textContent),
        scrolls: scroller.scrollWidth > scroller.clientWidth,
      }
    })
  for (const [width, scrolls] of [
    [1360, false],
    [1280, false],
    [900, true],
    [390, true],
  ] as const) {
    await page.setViewportSize({ width, height: 800 })
    await expect
      .poll(measure, { message: `宽 ${width}` })
      .toEqual({ names, kinds, offset: Array(7).fill(0), cut: [], scrolls })
  }
})

test('拖到别的格，镜号重排；撤销放回原处', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙', '丁戊')), 'table')
  await dragShot(page, 1, 5)
  expect(await visuals(page)).toEqual(['乙', '丙', '丁', '甲', '戊'])
  const numbers = () => page.locator('.shot').evaluateAll((shots) => shots.map((shot) => shot.getAttribute('data-no')))
  expect(await numbers()).toEqual(['1', '2', '1', '2', '3'])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(() => visuals(page)).toEqual(['甲', '乙', '丙', '丁', '戊'])

  // 按 Esc 取消拖动。
  const grip = (await shotAt(page, 1).locator('.shot-grip').boundingBox())!
  await page.mouse.move(grip.x + 5, grip.y + 5)
  await page.mouse.down()
  await page.mouse.move(grip.x + 5, grip.y + 300, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await visuals(page)).toEqual(['甲', '乙', '丙', '丁', '戊'])
})

test('勾选几镜一起改景别、移动、复制、删除', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙', '丁戊')), 'table')
  const bar = page.getByRole('toolbar', { name: '批量操作' })
  const pick = (no: number, shift = false) =>
    shotAt(page, no)
      .getByLabel('勾选这一镜')
      .click(shift ? { modifiers: ['Shift'] } : {})
  await pick(1)
  await pick(3, true)
  await expect(bar).toContainText('已选 3 镜')
  await pick(2)
  await bar.getByRole('button', { name: '改景别' }).click()
  await page.getByRole('menuitem', { name: '特写', exact: true }).click()
  const sizes = () => page.getByLabel('景别').evaluateAll((all) => all.map((one) => (one as HTMLSelectElement).value))
  await expect.poll(sizes).toEqual(['特写', '', '特写', '', ''])

  await bar.getByRole('button', { name: '移到' }).click()
  await page.getByRole('menuitem', { name: 'B · 第2格' }).click()
  await expect.poll(() => visuals(page)).toEqual(['乙', '丁', '戊', '甲', '丙'])
  await expect(bar).toContainText('已选 2 镜')
  await bar.getByRole('button', { name: '复制' }).click()
  await expect.poll(() => visuals(page)).toEqual(['乙', '丁', '戊', '甲', '丙', '甲', '丙'])
  await bar.getByRole('button', { name: '删除' }).click()
  await expect.poll(() => visuals(page)).toEqual(['乙', '丁', '戊', '甲', '丙'])
  await expect(bar).toBeHidden()
})

test('拖动时别人在另一镜打字，字还在原来那一镜；撤销后别人改的字也还在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙丁'), 'table')
  await caret(cell(b, 3))
  const typing = b.keyboard.type('继续写'.repeat(10), { delay: 20 })
  await dragShot(a, 2, 4)
  await typing
  await expect.poll(() => visuals(a)).toEqual(['甲', `丙${'继续写'.repeat(10)}`, '乙', '丁'])

  // 别人在移动后的那一镜里又写了几个字，再撤销移动。
  await caret(cell(b, 3))
  await b.keyboard.type('加几个字')
  await expect.poll(() => textOf(cell(a, 3))).toBe('乙加几个字')
  await a.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(() => visuals(a)).toEqual(['甲', '乙加几个字', `丙${'继续写'.repeat(10)}`, '丁'])
  await same(a, b)
})

test('别人正在写的镜拖不动，提示是谁', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'), 'table')
  await caret(cell(b, 2))
  await b.keyboard.type('正在写')
  await expect(shotAt(a, 2)).toHaveAttribute('data-writer', '小林正在写')
  await dragShot(a, 2, 1)
  await expect(a.getByText('小林正在写，先别动这里')).toBeVisible()
  expect(await visuals(a)).toEqual(['甲', '乙正在写', '丙'])
})
