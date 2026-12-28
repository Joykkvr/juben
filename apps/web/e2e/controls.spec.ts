import type { Page } from '@playwright/test'
import { api } from '@juben/contract'
import { caret, cell, editorOf, openScript, openTogether, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('点进时长框没改就离开，不会把别人刚填的改回去', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'), 'table')
  const fill = async (seconds: (page: Page) => ReturnType<Page['locator']>, value: string) => {
    await seconds(a).click()
    await seconds(b).fill(value)
    await seconds(b).press('Enter')
    // 等 A 也收到。
    await a.waitForTimeout(300)
    await cell(a, 2).click()
    await expect(seconds(a)).toHaveValue(value)
    await a.waitForTimeout(300)
    await expect(seconds(b)).toHaveValue(value)
  }
  await fill((page) => shotAt(page, 1).getByLabel('时长，秒'), '5')
  // 原来没填过的也一样。
  await fill((page) => page.locator('.segment').getByLabel('这一格的目标时长，秒'), '20')
})

test('正在选景别时，别人在同一镜打字，选项还都在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'), 'table')
  const size = shotAt(a, 1).getByLabel('景别')
  await size.focus()
  await expect(size.locator('option')).toHaveCount(9)
  await caret(cell(b, 1))
  await b.keyboard.type('字')
  await expect.poll(() => textOf(cell(a, 1))).toBe('甲字')
  await expect(size.locator('option')).toHaveCount(9)
  // 别人改了景别，正在选的框里也跟着变。
  const theirs = shotAt(b, 1).getByLabel('景别')
  await theirs.focus()
  await theirs.selectOption('全景')
  await expect(size).toHaveValue('全景')
  await size.selectOption('特写')
  await expect(size.locator('option')).toHaveCount(9)
  await cell(a, 2).click()
  await expect(size.locator('option')).toHaveText(['特写'])
  await expect(theirs).toHaveValue('特写')
})

test('删除以后变成只读，再点提示里的「撤销」，不会改动自己这边', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'), 'table')
  await shotAt(b, 2).getByTitle('更多操作').click()
  await b.getByRole('menuitem', { name: '删除' }).click()
  await expect.poll(() => visuals(a)).toEqual(['甲', '丙'])
  const { call } = await host.owner()
  const { id } = (await call(api.members)).find(({ name }) => name === '小林')!
  await call(api.updateMember, { params: { id }, body: { role: 'viewer' } })
  await expect(editorOf(b)).toHaveAttribute('contenteditable', 'false')
  await b.locator('[data-sonner-toast]').getByRole('button', { name: '撤销' }).click()
  await expect(b.getByText('现在不能编辑，撤销不了')).toBeVisible()
  expect(await visuals(b)).toEqual(['甲', '丙'])
})

test('故事板里往回跳，停在那一格的开头', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙丁戊己庚辛', '子丑寅卯辰巳午未', '天地玄黄宇宙洪荒')), 'board')
  await page.setViewportSize({ width: 1000, height: 620 })
  const board = page.locator('[data-board]')
  for (const [no, first] of [
    [3, '天'],
    [1, '甲'],
    [2, '子'],
    [1, '甲'],
  ] as const) {
    await page
      .getByRole('navigation', { name: '格' })
      .getByRole('button', { name: `第${no}格` })
      .click()
    const section = board.locator('section', { hasText: `第${no}格` })
    await expect.poll(async () => Math.round((await section.boundingBox())!.y - (await board.boundingBox())!.y)).toBe(0)
    await expect(section.locator('button', { hasText: first })).toBeInViewport({ ratio: 1 })
  }
})
