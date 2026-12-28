import type { Page } from '@playwright/test'
import { api } from '@juben/contract'
import { caret, cell, editorOf, openScript, openTogether, same, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import type { Host } from './host.ts'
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

test('别人在同一行前面加字，自己接着打的字不会散开', async ({ host }) => {
  // 镜头、音效这些行没有编号，各镜的又常常一样，协作库最容易认错。第一镜里还有两行一样的。
  const [a, b] = await openTogether(host, small('甲乙').replace('镜头：固定', '镜头：固定\n镜头：固定'))
  for (const [no, kind] of [
    [1, 'camera'],
    [2, 'camera'],
    [2, 'sound'],
    [2, 'visual'],
  ] as const) {
    const before = await textOf(cell(b, no, kind))
    await caret(cell(b, no, kind))
    await caret(cell(a, no, kind), 'start')
    const typing = b.keyboard.type('一二三四五六七八九十', { delay: 30 })
    await a.keyboard.type('加在前面', { delay: 40 })
    await typing
    await expect.poll(() => textOf(cell(a, no, kind))).toBe(`加在前面${before}一二三四五六七八九十`)
  }
  await same(a, b)
})

/** 管理员从一根网线连主机，小林直接连。 */
async function openWired(host: Host) {
  const id = await host.script(small('甲乙'))
  const wire = await host.wire()
  const [{ page: a }, { page: b }] = [await host.owner(), await host.member('小林')]
  await Promise.all([openScript(a, id, 'script', wire.url), openScript(b, id)])
  return { a, b, wire }
}

test('断网时锁住，恢复后自动合并，光标还在原来的字后面', async ({ host }) => {
  const { a, b, wire } = await openWired(host)
  await caret(cell(a, 1, 'camera'))
  await a.keyboard.type('断网前')
  wire.cut()
  await a.keyboard.type('刚断网')
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false', { timeout: 10_000 })
  await expect(a.getByRole('alert')).toContainText('和主机断开了')
  // 断网时别人又加了一镜，还在自己这一行的前面加了字。恢复以后这些会一次补上。
  await caret(cell(b, 2))
  await b.keyboard.press('ControlOrMeta+Enter')
  await b.keyboard.type('断网时别人写的')
  await caret(cell(b, 1, 'camera'), 'start')
  await b.keyboard.type('别人加的')

  wire.restore()
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
  await expect.poll(() => visuals(a)).toEqual(['甲', '乙', '断网时别人写的'])
  await editorOf(a).focus()
  await a.waitForTimeout(50)
  await a.keyboard.type('恢复后')
  await expect.poll(() => textOf(cell(b, 1, 'camera'))).toBe('别人加的固定断网前刚断网恢复后')
  await same(a, b)
})

test('主机就是这台电脑时，没有网络也能打开和编辑', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.owner()
  // 浏览器说这台电脑没有网络。
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }))
  await openScript(page, id)
  // 用着的时候网络断了：先锁住，又收到主机的消息就放开。
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'false')
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'true', { timeout: 6_000 })
})

for (const order of ['先选字再恢复', '先恢复再选字'] as const) {
  test(`拼音拼到一半时断网，选完字才锁住，之后照常收到别人的改动：${order}`, async ({ host }) => {
    const { a, b, wire } = await openWired(host)
    const ime = await inputMethod(a)
    await caret(cell(a, 1))
    await ime.spell('hong si')
    wire.cut()
    await expect(a.getByRole('alert')).toContainText('和主机断开了', { timeout: 10_000 })
    await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true')
    await caret(cell(b, 2))
    await b.keyboard.type('断网时别人写的')
    if (order === '先恢复再选字') {
      wire.restore()
      // 等它重新连上。
      await a.waitForTimeout(4_000)
    }
    await ime.choose('红丝')
    if (order === '先选字再恢复') {
      await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false')
      wire.restore()
    }
    await expect(a.getByRole('alert')).toBeHidden({ timeout: 10_000 })
    await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true')
    await expect.poll(() => textOf(cell(a, 2))).toBe('乙断网时别人写的')
    await expect.poll(() => textOf(cell(b, 1))).toBe('甲红丝')
    await caret(cell(b, 2))
    await b.keyboard.type('。恢复后又写的')
    await expect.poll(() => textOf(cell(a, 2))).toBe('乙断网时别人写的。恢复后又写的')
    await caret(cell(a, 1))
    await a.keyboard.type('绒')
    await a.keyboard.press('Enter')
    await a.keyboard.type('另起一段')
    await expect.poll(() => textOf(shotAt(b, 1).locator('p[data-kind=visual]').nth(1))).toBe('另起一段')
    await same(a, b)
  })
}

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

test('拼音拼到一半时被改成只读，选完字就锁住，之后照常看到别人的改动', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  const { call } = await host.owner()
  const ime = await inputMethod(b)
  await caret(cell(b, 1))
  await ime.spell('hong si')
  const { id } = (await call(api.members)).find(({ name }) => name === '小林')!
  await call(api.updateMember, { params: { id }, body: { role: 'viewer' } })
  await expect(b.getByText('只读', { exact: true })).toBeVisible()
  await ime.choose('红丝')
  await expect(editorOf(b)).toHaveAttribute('contenteditable', 'false')
  await expect(b.getByRole('alert')).toContainText('你刚写的内容没有存进主机')
  await caret(cell(a, 2))
  await a.keyboard.type('改成只读以后写的')
  await expect.poll(() => textOf(cell(b, 2))).toBe('乙改成只读以后写的')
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
