import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { caret, cell, editorOf, openScript, openTogether, same, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const UNFINISHED = `## A · 开头

**1（未定）**
柜门开了一条缝。

**2（3s）**
镜头：固定

## B · 中段

**1（3s）**
他探出头来。

## C · 结尾

**1（15s）**
灯灭了。`

const top = (page: Page) => page.getByRole('banner')
const button = (page: Page, name: string) => top(page).getByRole('button', { name, exact: true })
const asking = (page: Page) => page.getByRole('dialog')
const confirm = (page: Page, name: string) => asking(page).getByRole('button', { name, exact: true }).click()
const said = (page: Page, words: string) =>
  expect(page.locator('[data-sonner-toast]', { hasText: words })).toBeVisible()

async function expectStatus(pages: Page[], status: string): Promise<void> {
  for (const page of pages) await expect(top(page).getByText(status, { exact: true })).toBeVisible()
}

test('提交前列出没写完的地方和正在写的人，点一条跳过去；提交后还能写，也能撤回', async ({ host }) => {
  const [a, b] = await openTogether(host, UNFINISHED)
  await expectStatus([a, b], '草稿')
  await caret(cell(a, 4))
  await a.keyboard.type('彻底黑了。')
  await expect.poll(() => textOf(cell(b, 4))).toBe('灯灭了。彻底黑了。')

  await button(b, '提交批准').click()
  await expect(asking(b).getByRole('listitem')).toHaveText([
    /^A · 开头 · 第 1 镜没填时长$/,
    /^A · 开头 · 第 2 镜画面是空的$/,
    /^B · 中段合计 3\.0 秒，目标 15\.0 秒$/,
  ])
  await expect(asking(b)).toContainText('老张正在写')
  await b.setViewportSize({ width: 1360, height: 360 })
  await asking(b).getByRole('button', { name: 'B · 中段' }).click()
  await expect(asking(b)).toBeHidden()
  await expect(cell(b, 3)).toBeInViewport()

  // 填好一处，再打开就少一条。没填完的也能提交。
  await shotAt(b, 1).getByLabel('时长，秒').fill('12')
  await shotAt(b, 1).getByLabel('时长，秒').press('Enter')
  await button(b, '提交批准').click()
  await expect(asking(b).getByRole('listitem')).toHaveCount(2)
  await confirm(b, '提交批准')
  await expectStatus([a, b], '待批准')
  for (const page of [a, b]) await said(page, '剧本提交批准了')

  await caret(cell(b, 3))
  await b.keyboard.type('又缩回去。')
  await expect.poll(() => textOf(cell(a, 3))).toBe('他探出头来。又缩回去。')
  await expect(button(b, '批准')).toHaveCount(0)
  await button(b, '撤回').click()
  await expectStatus([a, b], '草稿')
  await expect(button(b, '提交批准')).toBeVisible()
})

test('批准以后，正在写的窗口 1 秒内就只能看，还能评论；退回草稿以后接着写', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'))
  await button(b, '提交批准').click()
  await confirm(b, '提交批准')
  await caret(cell(b, 1))
  const typing = b.keyboard.type('写'.repeat(150), { delay: 20 })
  await button(a, '批准').click()
  await expect(asking(a)).toContainText('小林正在写')
  const start = Date.now()
  await confirm(a, '批准')
  await expect(editorOf(b)).toHaveAttribute('contenteditable', 'false', { timeout: 1_000 })
  expect(Date.now() - start).toBeLessThan(1_000)
  await expectStatus([a, b], '已批准')
  for (const page of [a, b]) await said(page, '剧本批准了')
  await typing
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false')
  for (const name of ['提交批准', '撤回', '退回草稿', '剧本设置']) await expect(button(b, name)).toHaveCount(0)

  await shotAt(b, 2).hover()
  await shotAt(b, 2).getByTitle('写评论').click()
  await b.keyboard.type('批准了也能说')
  await b.keyboard.press('ControlOrMeta+Enter')
  await expect(shotAt(a, 2).getByTitle('1 条评论')).toBeVisible()

  await button(a, '版本').click()
  const panel = a.getByRole('complementary', { name: '版本' })
  await expect(panel).toContainText('退回草稿以后，才能存版本和恢复')
  await expect(panel.getByRole('listitem').first()).toContainText('批准的版本')
  await expect(panel.getByRole('button', { name: /存一个版本|恢复/ })).toHaveCount(0)

  await button(a, '退回草稿').click()
  await confirm(a, '退回草稿')
  await expectStatus([a, b], '草稿')
  await expect(editorOf(b)).toHaveAttribute('contenteditable', 'true')
  await expect(panel.getByRole('listitem').first()).toContainText('老张退回草稿')
  // 锁住那一瞬间没赶上的几个字，这时也补上了。
  await same(a, b)
  await caret(cell(b, 3))
  await b.keyboard.type('接着写')
  await expect.poll(() => textOf(cell(a, 3))).toBe('丙接着写')
})

test('断网时写的，连上以前剧本已经批准：说明没有存进去，退回草稿以后自动补上', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.member('小林')
  const { call } = await host.owner()
  const on = { params: { id } }
  await call(api.submitScript, on)
  const wire = await host.wire()
  await openScript(page, id, 'script', wire.url)
  await caret(cell(page, 1))
  wire.cut()
  await page.keyboard.type('没送到的')
  await call(api.approveScript, on)
  await expect(page.getByRole('alert')).toContainText('和主机断开了', { timeout: 12_000 })
  wire.restore()
  await expect(page.getByRole('alert')).toContainText('你刚写的内容没有存进主机', { timeout: 10_000 })
  await said(page, '剧本批准了')
  await call(api.reopenScript, on)
  await expect(page.getByRole('status').first()).toContainText('已保存', { timeout: 6_000 })
  await page.reload()
  await expect.poll(() => textOf(cell(page, 1))).toBe('甲没送到的')
})

test('只读的人只看得到状态；别的管理员先批准了，自己开着的确认就关掉', async ({ host }) => {
  const id = await host.script(small('甲'))
  const { page: viewer } = await host.member('阿青', 'viewer')
  const { page: a } = await host.owner()
  const { page: boss, call } = await host.member('老李', 'admin')
  await Promise.all([openScript(a, id), openScript(boss, id), viewer.goto(`/scripts/${id}`)])
  await expectStatus([viewer], '草稿')
  await expect(button(viewer, '提交批准')).toHaveCount(0)

  await button(a, '提交批准').click()
  await confirm(a, '提交批准')
  await button(a, '批准').click()
  await expect(asking(a)).toBeVisible()
  await call(api.approveScript, { params: { id } })
  await expectStatus([viewer, a, boss], '已批准')
  await expect(asking(a)).toBeHidden()
  await expect(button(viewer, '退回草稿')).toHaveCount(0)
  await expect(button(boss, '退回草稿')).toBeVisible()
  await button(a, '退回草稿').click()
  await expect(asking(a)).toBeVisible()
  await call(api.reopenScript, { params: { id } })
  await expectStatus([a], '草稿')
  await expect(asking(a)).toBeHidden()

  // 列表里也看得出来。
  await a.getByRole('link', { name: '回到剧本列表' }).click()
  await expect(a.getByRole('listitem').filter({ hasText: '出游' })).toContainText('草稿')
})

test('正在填时长时剧本批准了：填的不会丢，退回草稿以后补上', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await button(a, '提交批准').click()
  await confirm(a, '提交批准')
  const seconds = (page: Page) => shotAt(page, 1).getByLabel('时长，秒')
  await seconds(b).click()
  await b.keyboard.press('ControlOrMeta+A')
  await b.keyboard.type('12.5')
  await button(a, '批准').click()
  await confirm(a, '批准')
  await expectStatus([a, b], '已批准')
  await b.keyboard.press('Enter')
  await expect(editorOf(b)).toHaveAttribute('contenteditable', 'false')
  await expect(b.getByRole('alert')).toContainText('你刚写的内容没有存进主机')
  await button(a, '退回草稿').click()
  await confirm(a, '退回草稿')
  await expect(seconds(a)).toHaveValue('12.5')
  await expect(b.getByRole('alert')).toBeHidden()
})

test('剧本开着时改了身份，按钮马上跟着变', async ({ host }) => {
  const id = await host.script(small('甲'))
  const { page: a, call } = await host.owner()
  const { page: b } = await host.member('小林')
  await Promise.all([openScript(a, id), openScript(b, id)])
  await shotAt(a, 1).hover()
  await shotAt(a, 1).getByTitle('写评论').click()
  await a.keyboard.type('管理员写的')
  await a.keyboard.press('ControlOrMeta+Enter')
  await call(api.submitScript, { params: { id } })
  await b.getByRole('button', { name: '评论 1' }).click()
  await expect(button(b, '撤回')).toBeVisible()
  await expect(button(b, '批准')).toHaveCount(0)

  const lin = (await call(api.members)).find(({ name }) => name === '小林')!
  const become = (role: 'admin' | 'viewer') => call(api.updateMember, { params: { id: lin.id }, body: { role } })
  const resolve = b.getByRole('button', { name: '标记已解决' })
  await become('admin')
  await expect(button(b, '批准')).toBeVisible()
  await expect(resolve).toBeVisible()
  await become('viewer')
  await expect(button(b, '批准')).toHaveCount(0)
  await expect(resolve).toHaveCount(0)
})
