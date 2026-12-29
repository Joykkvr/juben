import type { Page } from '@playwright/test'
import { api } from '@juben/contract'
import { caret, cell, openScript, openTogether, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import type { Host } from './host.ts'
import { small } from './samples.ts'

const disconnected = (page: Page) => expect(page.getByRole('alert')).toContainText('和主机断开了', { timeout: 12_000 })
const leave = (page: Page) => page.getByRole('link', { name: '回到剧本列表' }).click()

test('断网后换到别的页面，没送到的内容留在后台，连上后补存', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.owner()
  const wire = await host.wire()
  await openScript(page, id, 'script', wire.url)
  await caret(cell(page, 1))
  wire.cut()
  await page.keyboard.type('断网后写的')
  await disconnected(page)
  await leave(page)
  await expect(page.getByText('《出游》刚写的内容还没存好')).toBeVisible()
  wire.restore()
  await expect(page.getByText('《出游》刚写的内容存好了')).toBeVisible({ timeout: 10_000 })
  await openScript(page, id)
  expect(await textOf(cell(page, 1))).toBe('甲断网后写的')
})

test('主机崩溃时刚写的还没存进硬盘，换到别的页面也不会丢', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.owner()
  await openScript(page, id)
  await caret(cell(page, 1))
  await page.keyboard.type('崩溃前写的')
  await host.stop()
  await disconnected(page)
  await leave(page)
  await expect(page.getByText('刚写的内容还没存好')).toBeVisible()
  await host.start()
  await expect(page.getByText('刚写的内容存好了')).toBeVisible({ timeout: 10_000 })
  await openScript(page, id)
  expect(await textOf(cell(page, 1))).toBe('甲崩溃前写的')
})

test('刚写完就换页面，不用等也不打扰，别人马上看不到我在线', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  await a.keyboard.type('写完就走')
  await leave(a)
  await expect(b.getByLabel(/^在线/)).toBeHidden({ timeout: 1_000 })
  await expect.poll(() => textOf(cell(b, 1))).toBe('甲写完就走')
  await expect(b.getByRole('status').first()).toContainText('已保存', { timeout: 6_000 })
  await expect(a.getByText('刚写的内容')).toHaveCount(0)
})

test('断线时关窗口，自己有没存好的内容才提醒', async ({ host }) => {
  const [writer, reader] = await openTogether(host, small('甲乙'))
  // 没点过的页面，浏览器一律不提醒。
  await caret(cell(reader, 1))
  await reader.keyboard.press('ArrowLeft')
  await caret(cell(writer, 1))
  await writer.keyboard.type('刚写的')
  await expect.poll(() => textOf(cell(reader, 1))).toBe('甲刚写的')
  await host.stop()
  await disconnected(writer)
  await disconnected(reader)

  const asked = writer.waitForEvent('dialog')
  await writer.close({ runBeforeUnload: true })
  expect((await asked).type()).toBe('beforeunload')
  await (await asked).dismiss()
  const closed = reader.waitForEvent('close')
  await reader.close({ runBeforeUnload: true })
  await closed

  await host.start()
  await expect(writer.getByRole('status').first()).toContainText('已保存', { timeout: 10_000 })
})

/** 小林从一根网线打开剧本，断网后写了几个字，这时被改成只读。 */
async function lockedOffline(host: Host) {
  const id = await host.script(small('甲乙'))
  const { page } = await host.member('小林')
  const { call } = await host.owner()
  const lin = (await call(api.members)).find(({ name }) => name === '小林')!
  const wire = await host.wire()
  await openScript(page, id, 'script', wire.url)
  await caret(cell(page, 1))
  wire.cut()
  await page.keyboard.type('没送到的')
  await call(api.updateMember, { params: { id: lin.id }, body: { role: 'viewer' } })
  await disconnected(page)
  const unlock = () => call(api.updateMember, { params: { id: lin.id }, body: { role: 'editor' } })
  return { page, wire, unlock }
}

test('断网时被改成只读：连上后说明没存进去，改回来就自动补存', async ({ host }) => {
  const { page, wire, unlock } = await lockedOffline(host)
  const status = page.getByRole('status').first()
  wire.restore()
  await expect(page.getByRole('alert')).toContainText('你刚写的内容没有存进主机', { timeout: 10_000 })
  await expect(status).toHaveText('没有存进去')
  await unlock()
  await expect(status).toContainText('已保存', { timeout: 6_000 })
  await expect(page.getByRole('alert')).toBeHidden()
  await page.reload()
  await expect.poll(() => textOf(cell(page, 1))).toBe('甲没送到的')
})

test('断网时被改成只读，又离开了剧本页：说明没存进去，可以复制全文', async ({ host }) => {
  const { page, wire } = await lockedOffline(host)
  await leave(page)
  wire.restore()
  await expect(page.getByText('《出游》刚写的内容没有存进去：剧本现在只能看')).toBeVisible({ timeout: 10_000 })
  await page.context().grantPermissions(['clipboard-read'])
  await page.getByRole('button', { name: '复制全文' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('甲没送到的')
})

test('刚写完就被停用：送到了的不再提醒，没送到的如实说', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const owner = await host.owner()
  await openScript(owner.page, id)
  const [lin, chen] = [await host.member('小林'), await host.member('小陈')]
  const members = await owner.call(api.members)
  const disable = (name: string) =>
    owner.call(api.updateMember, {
      params: { id: members.find((member) => member.name === name)!.id },
      body: { disabled: true },
    })
  const signedOut = (page: Page) => expect(page.getByText('这台电脑还没有加入')).toBeVisible({ timeout: 12_000 })

  await openScript(lin.page, id)
  await caret(cell(lin.page, 1))
  await lin.page.keyboard.type('送到了的')
  await expect.poll(() => textOf(cell(owner.page, 1))).toBe('甲送到了的')
  await disable('小林')
  await signedOut(lin.page)
  await lin.page.waitForTimeout(500)
  await expect(lin.page.getByText('刚写的内容')).toHaveCount(0)

  const wire = await host.wire()
  await openScript(chen.page, id, 'script', wire.url)
  await caret(cell(chen.page, 2))
  wire.cut()
  await chen.page.keyboard.type('没送到的')
  await disable('小陈')
  await disconnected(chen.page)
  wire.restore()
  await signedOut(chen.page)
  await expect(chen.page.getByText('《出游》刚写的内容没有存进去：这台电脑已经退出')).toBeVisible()
})

test('主机升级后页面自己刷新：评论没写完先等着，刷新以后接着写', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page, call } = await host.owner()
  let isUpgraded = false
  await page.routeWebSocket(/\/collab/, (socket) => {
    const server = socket.connectToServer()
    server.onMessage((message) => {
      if (!isUpgraded || typeof message === 'string') return socket.send(message)
      const text = message.toString('latin1').replace(/"version":"\d\.\d\.\d"/, '"version":"9.9.9"')
      socket.send(Buffer.from(text, 'latin1'))
    })
  })
  await openScript(page, id)
  const composer = page.getByPlaceholder('写评论')
  const ask = async () => {
    await shotAt(page, 1).hover()
    await shotAt(page, 1).getByTitle('写评论').click()
  }
  await ask()
  await page.keyboard.type('写了很久')
  const reloaded = page.waitForEvent('load')
  isUpgraded = true
  await call(api.updateScript, { params: { id }, body: { title: '出游记' } })
  await expect(page.getByRole('heading', { name: '出游记' })).toBeVisible()
  // 每秒看一次能不能刷新。
  await page.waitForTimeout(1_500)
  await page.keyboard.type('还没写完')
  await expect(composer).toHaveValue('写了很久还没写完')
  await page.keyboard.press('Escape')
  await reloaded
  await ask()
  await expect(composer).toHaveValue('写了很久还没写完')
})
