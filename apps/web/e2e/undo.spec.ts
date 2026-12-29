import { caret, cell, dragShot, inputMethod, openScript, openTogether, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const UNDO = 'ControlOrMeta+z'
const REDO = 'ControlOrMeta+Shift+z'

test('打字、拖动两次，再一步步撤销和重做，每一步都对得上', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙')), 'table')
  await caret(cell(page, 1))
  await page.keyboard.type('abc')
  await dragShot(page, 1, 3)
  expect(await visuals(page)).toEqual(['乙', '甲abc', '丙'])
  await dragShot(page, 2, 1)
  expect(await visuals(page)).toEqual(['甲abc', '乙', '丙'])
  for (const [key, expected] of [
    [UNDO, ['乙', '甲abc', '丙']],
    [UNDO, ['甲abc', '乙', '丙']],
    [UNDO, ['甲', '乙', '丙']],
    [REDO, ['甲abc', '乙', '丙']],
    [REDO, ['乙', '甲abc', '丙']],
    [REDO, ['甲abc', '乙', '丙']],
  ] as const) {
    await page.keyboard.press(key)
    await expect.poll(() => visuals(page)).toEqual(expected)
  }
})

test('焦点在勾选框上时按撤销，只撤自己写的，别人加在前面的字不动', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'), 'table')
  await caret(cell(a, 1))
  await a.keyboard.type('abc')
  await caret(cell(b, 1), 'start')
  await b.keyboard.type('别人写的')
  await expect.poll(() => textOf(cell(a, 1))).toBe('别人写的甲abc')
  await shotAt(a, 2).getByLabel('勾选这一镜').click()
  await a.keyboard.press(UNDO)
  await expect.poll(() => textOf(cell(b, 1))).toBe('别人写的甲')
  expect(await textOf(cell(a, 1))).toBe('别人写的甲')
  await a.keyboard.press(REDO)
  await expect.poll(() => textOf(cell(b, 1))).toBe('别人写的甲abc')
})

test('改景别以后按撤销，撤的是景别；在时长里按，撤的是输入框自己的字', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙')), 'table')
  const size = shotAt(page, 2).getByLabel('景别')
  await size.focus()
  await size.selectOption('特写')
  await page.keyboard.press(UNDO)
  await expect(size).toHaveValue('')

  await caret(cell(page, 1))
  await page.keyboard.type('abc')
  const seconds = shotAt(page, 1).getByLabel('时长，秒')
  await seconds.click()
  await seconds.press('End')
  await seconds.press('5')
  await expect(seconds).toHaveValue('35')
  await page.keyboard.press(UNDO)
  await expect(seconds).toHaveValue('3')
  // 输入框里没有可撤的了，再按也不会去动正文。
  await page.keyboard.press(UNDO)
  await page.keyboard.press(UNDO)
  expect(await visuals(page)).toEqual(['甲abc', '乙', '丙'])
})

test('在故事板里按撤销，不会改看不见的正文', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙')))
  await caret(cell(page, 1))
  await page.keyboard.type('abc')
  const view = (name: string) => page.getByRole('navigation', { name: '视图' }).getByRole('button', { name })
  await view('故事板').click()
  await page.keyboard.press(UNDO)
  await view('剧本').click()
  expect(await visuals(page)).toEqual(['甲abc', '乙', '丙'])
})

test('拼音拼了很久才选字，撤销一次整个词就没了，不会露出拼音', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')))
  const ime = await inputMethod(page)
  await caret(cell(page, 1))
  await page.keyboard.type('先写')
  await page.waitForTimeout(600)
  for (const spelling of ['h', 'hong', 'hong si']) {
    await ime.spell(spelling)
    await page.waitForTimeout(600)
  }
  await ime.choose('红丝')
  await page.waitForTimeout(100)
  await page.keyboard.press(UNDO)
  await expect.poll(() => visuals(page)).toEqual(['甲先写'])
  await page.keyboard.press(REDO)
  await expect.poll(() => visuals(page)).toEqual(['甲先写红丝'])
})
