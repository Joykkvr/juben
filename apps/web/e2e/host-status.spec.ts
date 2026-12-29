import { api } from '@juben/contract'
import type { HostStatus } from '@juben/contract'
import { newId } from '@juben/script'
import type { Locator, Page } from '@playwright/test'
import { caret, cell, openScript } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const row = (page: Page, label: string) => page.locator('dl > div').filter({ hasText: label })
/** 每次快进到下一回刷新，直到页面上有这段文字。 */
const refreshUntil = (page: Page, target: Locator, text: string) =>
  expect(async () => {
    await page.clock.fastForward(5_000)
    await expect(target).toContainText(text, { timeout: 500 })
  }).toPass()
const person = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name })

test('管理员能看到主机现在怎么样，别人那边有变化，这里自己更新', async ({ host }) => {
  const id = await host.script(small('甲'), '第一集')
  await host.script(small('乙'), '第二集')
  const { page: lin } = await host.member('小林')
  await openScript(lin, id)
  const { page, call } = await host.owner()
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('link', { name: '主机' }).click()
  await expect(page.getByRole('heading', { name: '主机状态' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '在线 2 人' })).toBeVisible()
  await expect(person(page, '老张')).toContainText('没有打开剧本')
  await expect(person(page, '小林')).toContainText('正开着「第一集」')
  await expect(row(page, '最近一次保存')).toContainText(/今天 \d\d:\d\d，「第二集」/)
  await expect(row(page, '最近一次备份')).toContainText('还没有自动备份')
  await expect(row(page, '剩余空间')).toContainText(/还剩 [\d.]+ (GB|TB)，共 [\d.]+ (GB|TB)/)
  await expect(row(page, '剩余空间')).toContainText((await call(api.hostStatus)).disk.directory)

  await caret(cell(lin, 1))
  await lin.keyboard.type('，写了几个字')
  await refreshUntil(page, row(page, '最近一次保存'), '「第一集」')
  await lin.goto('/')
  await refreshUntil(page, person(page, '小林'), '没有打开剧本')
})

test('同事连不上时要用的地址能复制；有几个地址、没连上网络都说清楚', async ({ host }) => {
  const { page, call } = await host.owner()
  const answer: HostStatus = {
    ...(await call(api.hostStatus)),
    addresses: ['http://192.168.1.10:5190', 'http://10.0.0.3:5190'],
  }
  await page.route('**/api/host', (route) => route.fulfill({ json: answer }))
  await page.goto('/host')
  await expect(row(page, '地址')).toContainText('http://192.168.1.10:5190')
  await expect(row(page, '地址')).toContainText('第一个打不开就换下一个')
  await row(page, '地址').getByRole('button', { name: '复制' }).nth(1).click()
  await expect(page.getByText('已复制')).toBeVisible()

  answer.addresses = []
  await page.reload()
  await expect(row(page, '地址')).toContainText('主机没有连上网络，同事现在连不进来')
  await expect(row(page, '地址').getByRole('button', { name: '复制' })).toHaveCount(0)
})

test('存不进硬盘、空间快满时写明白；连不上主机时也说一声，主机回来自动恢复', async ({ host }) => {
  const { page, call } = await host.owner()
  const answer: HostStatus = {
    ...(await call(api.hostStatus)),
    unsaved: [newId(), newId()].map((id) => ({ id, title: '第一集', reason: '主机硬盘写满了' })),
    disk: { directory: `/Users/plume/${'LongFolderName/'.repeat(12)}`, freeBytes: 860e6, totalBytes: 994.7e9 },
  }
  await page.clock.install()
  await page.route('**/api/host', (route) => route.fulfill({ json: answer }))
  // 桌面窗口最窄只能拉到这么宽。
  await page.setViewportSize({ width: 960, height: 760 })
  await page.goto('/host')
  await expect(page.getByText('「第一集」现在存不进去：主机硬盘写满了')).toHaveCount(2)
  await expect(row(page, '剩余空间')).toContainText('还剩 860 MB，共 995 GB')
  await expect(row(page, '剩余空间')).toContainText('快满了')
  for (const part of [page.getByRole('main'), page.getByRole('banner')])
    expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)

  await page.unroute('**/api/host')
  await page.route('**/api/host', (route) => route.abort())
  await refreshUntil(page, page.getByRole('main'), '读取失败')
  await page.unroute('**/api/host')
  await refreshUntil(page, row(page, '最近一次保存'), '还没有写过剧本')
  await expect(page.getByText('读取失败')).toBeHidden()
  await expect(row(page, '剩余空间')).not.toContainText('快满了')
})

test('编辑和只读的人看不到「主机」', async ({ host }) => {
  for (const role of ['editor', 'viewer'] as const) {
    const { page } = await host.member('小林', role)
    await page.goto('/host')
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    await expect(page.getByRole('link', { name: '主机' })).toBeHidden()
  }
})
