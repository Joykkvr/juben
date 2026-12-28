import { caret, cell, editorOf, openScript, openTogether, same, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('格：设为格、新建、改目标时长、整格下移、取消、删除后撤销', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(`开场\n\n${small('甲乙', '丙')}`))
  const titles = page.locator('.segment-title')
  const menu = async (index: number, item: string) => {
    await page.locator('.segment').nth(index).getByTitle('更多操作').click()
    await page.getByRole('menuitem', { name: item }).click()
  }
  await caret(editorOf(page).locator('p', { hasText: '开场' }))
  await page.getByRole('button', { name: '设为格' }).click()
  await expect(titles).toHaveText(['开场', 'A · 第1格', 'B · 第2格'])

  const target = page.locator('.segment').nth(1).getByLabel('这一格的目标时长，秒')
  await target.fill('6')
  await target.press('Enter')
  await expect(page.locator('.segment').nth(1)).toHaveAttribute('data-status', 'ok')
  await expect(page.locator('.segment').nth(2)).toHaveAttribute('data-status', 'mismatch')

  await menu(1, '整格下移')
  await expect(titles).toHaveText(['开场', 'B · 第2格', 'A · 第1格'])
  expect(await visuals(page)).toEqual(['丙', '甲', '乙'])
  await menu(2, '取消这一格')
  await expect(editorOf(page).locator('h2')).toHaveText('A · 第1格')
  await expect(shotAt(page, 2)).toHaveAttribute('data-no', '2')

  await menu(1, '删除整格和里面的镜')
  await expect(page.locator('.shot')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).last().click()
  await expect(page.locator('.shot')).toHaveCount(3)

  // 新的一格放在光标所在那一格的后面。
  await caret(cell(page, 3))
  await page.getByRole('button', { name: '新建一格' }).click()
  await page.keyboard.type('C · 结尾')
  await expect(titles.last()).toHaveText('C · 结尾')
  await expect(page.locator('.shot')).toHaveCount(4)
})

test('移动时别人在另一镜打字，字还在原来那一镜；撤销后别人改的字也还在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙丁'))
  await caret(cell(b, 3))
  const typing = b.keyboard.type('继续写'.repeat(10), { delay: 20 })
  await caret(cell(a, 2))
  await a.keyboard.press('Alt+ArrowDown')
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

test('别人正在写的镜：能改字，不能移、删、切，提示是谁', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'))
  await caret(cell(b, 2))
  await b.keyboard.type('正在写')
  await expect(shotAt(a, 2)).toHaveAttribute('data-writer', '小林正在写')
  const blocked = a.getByText('小林正在写，先别动这里')
  const before = await visuals(a)

  for (const item of ['上移', '删除']) {
    await shotAt(a, 2).getByTitle('更多操作').click()
    await a.getByRole('menuitem', { name: item }).click()
    await expect(blocked).toBeVisible()
    expect(await visuals(a)).toEqual(before)
  }
  // 从中间切成两镜，会把对方正在写的后半段挪走。
  await caret(cell(a, 2), 'start')
  await a.keyboard.press('ArrowRight')
  await a.getByRole('button', { name: '切成镜头' }).click()
  expect(await visuals(a)).toEqual(before)
  // 选中一大片再按删除，也一样拦住。
  await caret(cell(a, 1), 'start')
  await a.keyboard.press('ControlOrMeta+a')
  await a.keyboard.press('Backspace')
  expect(await visuals(a)).toEqual(before)

  await caret(cell(a, 2), 'start')
  await a.keyboard.type('可以改字')
  await expect.poll(() => textOf(cell(b, 2))).toBe('可以改字乙正在写')
})
