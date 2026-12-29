import type { Locator, Page } from '@playwright/test'
import { caret, cell, dragShot, editorOf, openTogether, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const STORY = `## A · 第1格

**1（3s）**
柜门开了一条缝。

**2（3s）**
他探出头来。

**3（3s）**
远处有人喊。

**4（3s）**
灯灭了。`

const panelOf = (page: Page) => page.getByRole('complementary', { name: '版本' })
const row = (page: Page, name: string) => panelOf(page).getByRole('listitem').filter({ hasText: name })
const comparison = (page: Page) => page.getByRole('dialog', { name: '对比版本' })

async function openHistory(page: Page): Promise<void> {
  await page.getByRole('button', { name: '版本', exact: true }).click()
  await expect(panelOf(page)).toBeVisible()
}

async function save(page: Page, name: string): Promise<void> {
  await panelOf(page).getByRole('button', { name: '存一个版本' }).click()
  await page.getByLabel('版本名').fill(name)
  await page.keyboard.press('Enter')
  await expect(row(page, name)).toBeVisible()
}

async function restore(page: Page, name: string): Promise<Locator> {
  await row(page, name).getByRole('button', { name: '恢复' }).click()
  return page.getByRole('dialog')
}

/** 在「从」「到」里选一个版本。 */
async function pick(page: Page, label: string, name: string): Promise<void> {
  const select = comparison(page).getByLabel(label, { exact: true })
  await select.selectOption(await select.locator('option', { hasText: name }).getAttribute('value'))
}

test('存一个版本，改几处再对比：删掉、挪动、改过的字都标出来；也能比较两个旧版本', async ({ host }) => {
  const [a, b] = await openTogether(host, STORY, 'table')
  await openHistory(a)
  await expect(row(a, '导入时的内容')).toContainText('老张')
  await save(a, '第一稿')

  await caret(cell(b, 1), 'start')
  await b.keyboard.type('旧')
  await dragShot(b, 4, 1)
  await shotAt(b, 3).hover()
  await shotAt(b, 3).getByTitle('更多操作').click()
  await b.getByRole('menuitem', { name: '删除', exact: true }).click()
  await expect.poll(() => visuals(a)).toEqual(['灯灭了。', '旧柜门开了一条缝。', '远处有人喊。'])

  await row(a, '第一稿').getByRole('button', { name: '对比' }).click()
  await expect(comparison(a)).toContainText('删除 1 镜 · 移动 1 镜 · 改动 1 镜')
  const change = (title: string) => comparison(a).getByRole('listitem').filter({ hasText: title })
  await expect(change('第 1 镜')).toContainText('移动原来在 A · 第1格 · 第 4 镜')
  await expect(change('第 2 镜').filter({ hasText: '改动' }).locator('ins')).toHaveText('旧')
  await expect(change('他探出头来').locator('del').last()).toHaveText('他探出头来。')
  await comparison(a).getByRole('button', { name: '关闭' }).click()

  // 别人存的版本，开着的面板里马上看到。
  await openHistory(b)
  await save(b, '第二稿')
  await expect(row(a, '第二稿')).toContainText('小林')
  await row(a, '第一稿').getByRole('button', { name: '对比' }).click()
  await pick(a, '到', '第二稿')
  await expect(comparison(a)).toContainText('删除 1 镜 · 移动 1 镜 · 改动 1 镜')
  await pick(a, '到', '导入时的内容')
  await expect(comparison(a)).toContainText('两边的内容一样')
})

test('恢复旧版本：两个窗口一起变回去，都知道是谁恢复的；恢复之前的内容还能找回来', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'))
  await caret(cell(a, 1))
  await a.keyboard.type('一')
  await openHistory(a)
  await save(a, '第一稿')
  await caret(cell(a, 1))
  await a.keyboard.type('二')
  await caret(cell(b, 3))
  await b.keyboard.type('刚写的')
  await expect.poll(() => visuals(a)).toEqual(['甲一二', '乙', '丙刚写的'])

  const question = await restore(a, '第一稿')
  await expect(question).toContainText('小林正在写')
  await question.getByRole('button', { name: '取消' }).click()
  await expect.poll(() => visuals(b)).toEqual(['甲一二', '乙', '丙刚写的'])
  await (await restore(a, '第一稿')).getByRole('button', { name: '恢复' }).click()
  for (const page of [a, b]) {
    await expect.poll(() => visuals(page)).toEqual(['甲一', '乙', '丙'])
    await expect(page.getByText('老张把剧本恢复到了旧版本')).toBeVisible()
  }
  await expect(row(a, '老张恢复到')).toContainText('第一稿')

  // 恢复之前的那几步不能再撤销，不然会把换掉的字又拼回来。
  await editorOf(a).focus()
  await a.keyboard.press('ControlOrMeta+z')
  await a.keyboard.press('ControlOrMeta+z')
  await caret(cell(b, 2))
  await b.keyboard.type('接着写')
  await expect.poll(() => visuals(a)).toEqual(['甲一', '乙接着写', '丙'])

  await (await restore(a, '恢复之前的内容')).getByRole('button', { name: '恢复' }).click()
  for (const page of [a, b]) await expect.poll(() => visuals(page)).toEqual(['甲一二', '乙', '丙刚写的'])
})

test('只读的人能看、能对比，不能存也不能恢复', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.member('阿青', 'viewer')
  await page.goto(`/scripts/${id}`)
  await expect(shotAt(page, 2)).toBeVisible()
  await openHistory(page)
  await row(page, '导入时的内容').getByRole('button', { name: '对比' }).click()
  await expect(comparison(page)).toContainText('两边的内容一样')
  await expect(page.getByRole('button', { name: '恢复' })).toHaveCount(0)
  await comparison(page).getByRole('button', { name: '关闭' }).click()
  await expect(panelOf(page).getByRole('button', { name: /存一个版本|恢复/ })).toHaveCount(0)
  expect(await textOf(cell(page, 1))).toBe('甲')
})
