import { caret, cell, editorOf, openScript, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('普通段落切成镜头，从中间再切成两镜', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script('第一段。\n\n第二段。\n\n第三段前半，后半。'))
  await caret(editorOf(page).locator('p', { hasText: '第一段' }), 'start')
  // 选中前两段：从第一段开头到第二段「段」字前面。
  await page.keyboard.press('Shift+ArrowDown')
  for (let i = 0; i < 2; i += 1) await page.keyboard.press('Shift+ArrowRight')
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect(page.locator('.shot')).toHaveCount(2)
  expect(await visuals(page)).toEqual(['第一段。', '第二段。'])

  await caret(editorOf(page).locator('p', { hasText: '第三段' }))
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect(page.locator('.shot')).toHaveCount(3)
  await caret(cell(page, 3))
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowLeft')
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect.poll(() => visuals(page)).toEqual(['第一段。', '第二段。', '第三段前半，', '后半。'])
})

test('回车分段，空段再回车新建一镜；退格合并', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')))
  await caret(cell(page, 1))
  await page.keyboard.press('Enter')
  await page.keyboard.type('第二段')
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveText(['甲', '第二段'])

  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新的一镜')
  await expect(page.locator('.shot')).toHaveCount(2)
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveCount(2)
  expect(await textOf(cell(page, 2))).toBe('新的一镜')
  await expect(shotAt(page, 2)).toHaveAttribute('data-no', '2')

  await caret(shotAt(page, 1).locator('p[data-kind=visual]').nth(1), 'start')
  await page.keyboard.press('Backspace')
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveText(['甲第二段'])
})

test('直接打标记也能建镜、改类型', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(''))
  await editorOf(page).locator('p').first().click()
  await page.keyboard.type('1（2.5s）')
  await page.keyboard.type('门打开。')
  await page.keyboard.press('Enter')
  await page.keyboard.type('对白：走吧')
  await expect(page.locator('.shot')).toHaveCount(1)
  await expect(page.getByLabel('时长，秒')).toHaveValue('2.5')
  expect(await textOf(cell(page, 1))).toBe('门打开。')
  expect(await textOf(cell(page, 1, 'dialogue'))).toBe('走吧')
})
