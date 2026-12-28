import type { Page } from '@playwright/test'
import { api } from '@juben/contract'
import { caret, cell, editorOf, openScript, openTogether, same, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

/** 模拟中文输入法：先出现拼音，选字后变成汉字。 */
async function inputMethod(page: Page) {
  const session = await page.context().newCDPSession(page)
  return {
    spell: (text: string) =>
      session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }),
    choose: (text: string) => session.send('Input.insertText', { text }),
  }
}

test('拼音打到一半时，别人改同一镜的其他列、改别的镜，都不打断', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'))
  const ime = await inputMethod(a)
  await caret(cell(a, 2))
  await caret(cell(b, 2, 'camera'))
  for (const word of ['你好', '柜门开了', '绒球']) {
    for (const spelling of ['n', 'ni', 'ni h', 'ni hao']) {
      await ime.spell(spelling)
      await b.keyboard.type('字')
    }
    await ime.choose(word)
  }
  await expect.poll(() => textOf(cell(b, 2))).toBe('乙你好柜门开了绒球')
  await expect.poll(() => textOf(cell(a, 2, 'camera'))).toBe(`固定${'字'.repeat(12)}`)
  await same(a, b)
})

test('拼音还没选字时先收着别人的改动，选完字马上合并', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  const ime = await inputMethod(a)
  await caret(cell(a, 1))
  await ime.spell('hong si')
  await caret(cell(b, 1), 'start')
  await b.keyboard.type('对方写的')
  // 保存状态不受影响。显示「已保存」时，对方写的早就送到这边了。
  await expect(a.getByRole('status').first()).toContainText('已保存')
  expect(await textOf(cell(a, 1))).toBe('甲hong si')
  await ime.choose('红丝')
  await expect.poll(() => textOf(cell(a, 1))).toBe('对方写的甲红丝')
  await same(a, b)
})

test('两个人在同一段里各写 200 字，一个用输入法，400 字都在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  const ime = await inputMethod(a)
  await caret(cell(a, 1))
  await caret(cell(b, 1), 'start')
  for (let i = 0; i < 50; i += 1) {
    await Promise.all([ime.spell('hong si xian').then(() => ime.choose('红丝绒线')), b.keyboard.type('一二三四')])
  }
  const expected = `${'一二三四'.repeat(50)}甲${'红丝绒线'.repeat(50)}`
  await expect.poll(() => textOf(cell(a, 1))).toBe(expected)
  await same(a, b)
})

test('断网时锁住，恢复后自动合并，断网前后写的都在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  await a.keyboard.type('断网前')
  await a.context().setOffline(true)
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false', { timeout: 10_000 })
  await expect(a.getByRole('alert')).toContainText('和主机断开了')
  await caret(cell(b, 2))
  await b.keyboard.type('断网时别人写的')

  await a.context().setOffline(false)
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
  await expect.poll(() => textOf(cell(a, 2))).toBe('乙断网时别人写的')
  await caret(cell(a, 1))
  await a.keyboard.type('恢复后')
  await expect.poll(() => textOf(cell(b, 1))).toBe('甲断网前恢复后')
  await same(a, b)
})

test('主机卡住但连接没断，8 秒后也锁住，好了以后补上', async ({ host }) => {
  test.skip(process.platform === 'win32', 'Windows 不能让程序停在半路')
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  host.pause()
  await a.keyboard.type('卡住时写的')
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false', { timeout: 10_000 })
  await expect(a.getByRole('alert')).toContainText('和主机断开了')
  host.resume()
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
  await expect.poll(() => textOf(cell(b, 1))).toBe('甲卡住时写的')
})

test('主机崩溃再启动，页面自己恢复，没存进硬盘的内容补回来', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  await a.keyboard.type('最后几个字')
  await host.stop()
  await expect(a.getByRole('alert')).toContainText('和主机断开了', { timeout: 10_000 })
  await host.start()
  for (const page of [a, b]) {
    await expect(editorOf(page)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
    await expect.poll(() => textOf(cell(page, 1))).toBe('甲最后几个字')
  }
  await expect(a.getByRole('status').first()).toContainText('已保存', { timeout: 10_000 })
})

test('改成只读立即锁住，停用立即退出', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.member('小林')
  const { page: owner } = await host.owner()
  await openScript(page, id)

  await owner.goto('/members')
  await owner.getByLabel('小林 的身份').selectOption('viewer')
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'false')
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '切成镜头' })).toBeHidden()

  await owner.getByRole('button', { name: '小林 的更多操作' }).click()
  await owner.getByRole('menuitem', { name: '停用' }).click()
  await owner.getByRole('button', { name: '停用' }).click()
  await expect(page.getByRole('heading', { name: '这台电脑还没有加入' })).toBeVisible()
})

test('剧本被删除时，正在看的人立刻知道', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲'))
  const { call } = await host.owner()
  await call(api.trashScript, { params: { id: a.url().match(/scripts\/(\w+)/)![1]! } })
  await expect(b.getByRole('heading', { name: '这份剧本不在了' })).toBeVisible()
})

test('两个人都能看到对方在线、光标和名字，光标不撑高那一行', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await expect(a.getByLabel('在线：小林')).toBeVisible()
  const height = async () => (await shotAt(a, 2).boundingBox())!.height
  const before = await height()
  await caret(cell(b, 2))
  await expect(cell(a, 2).locator('.collaboration-carets__label')).toHaveText('小林')
  expect(await height()).toBe(before)
  await b.close()
  await expect(a.getByLabel('在线：小林')).toBeHidden()
})
