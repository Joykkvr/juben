import { api } from '@juben/contract'
import type { HostStatus } from '@juben/contract'
import { newId } from '@juben/script'
import type { Locator, Page } from '@playwright/test'
import { pretendApp } from './app.ts'
import { caret, cell, openScript } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'
import { openSettings, rowOn } from './settings.ts'

/** 「主机」页最上面那张卡片。 */
const state = (page: Page) => page.getByRole('main').getByRole('region', { name: '主机', exact: true })
/** 每次快进到下一回刷新，直到页面上有这段文字。 */
const refreshUntil = (page: Page, target: Locator, text: string) =>
  expect(async () => {
    await page.clock.fastForward(5_000)
    await expect(target).toContainText(text, { timeout: 500 })
  }).toPass()
const person = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name })

test('管理员能看到主机现在怎么样，别人那边有变化，这里自己更新', async ({ host }) => {
  const id = await host.script(small('甲'), '第一集')
  await host.script(small('乙'), '第二集')
  const { page: lin } = await host.member('小林')
  await openScript(lin, id)
  const { page, call } = await host.owner()
  await page.clock.install()
  await page.goto('/')
  await openSettings(page, '主机')
  await expect(state(page)).toContainText('运行中')
  await expect(page.getByRole('heading', { name: '在线 2 人' })).toBeVisible()
  await expect(person(page, '老张')).toContainText('没有打开剧本')
  await expect(person(page, '小林')).toContainText('「第一集」')
  await expect(state(page)).toContainText(/最近一次保存今天 \d\d:\d\d，「第二集」/)

  await caret(cell(lin, 1))
  await lin.keyboard.type('，写了几个字')
  await refreshUntil(page, state(page), '「第一集」')
  await lin.goto('/')
  await refreshUntil(page, person(page, '小林'), '没有打开剧本')

  await openSettings(page, '设置')
  await expect(rowOn(page, '自动备份')).toContainText('还没有备份过')
  await expect(rowOn(page, '剧本存放')).toContainText(/还剩 [\d.]+ (GB|TB)，共 [\d.]+ (GB|TB)/)
  await expect(rowOn(page, '剧本存放')).toContainText((await call(api.hostStatus)).disk.directory)
})

test('同事连不上时要用的地址能复制；有几个地址、没连上网络都说清楚', async ({ host }) => {
  const { page, call } = await host.owner()
  const answer: HostStatus = {
    ...(await call(api.hostStatus)),
    addresses: ['http://192.168.1.10:5190', 'http://10.0.0.3:5190'],
  }
  await page.route('**/api/host', (route) => route.fulfill({ json: answer }))
  await page.goto('/settings/host')
  await expect(state(page)).toContainText('http://192.168.1.10:5190')
  await expect(state(page)).toContainText('第一个打不开就换下一个')
  await state(page).getByRole('button', { name: '复制' }).nth(1).click()
  await expect(page.getByText('已复制')).toBeVisible()

  answer.addresses = []
  await page.reload()
  await expect(state(page)).toContainText('没有连上网络')
  await expect(state(page)).toContainText('同事现在连不进来')
  await expect(state(page).getByRole('button', { name: '复制' })).toHaveCount(0)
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
  await page.goto('/settings/host')
  await expect(page.getByText('「第一集」现在存不进去：主机硬盘写满了')).toHaveCount(2)
  const fits = async () => {
    for (const part of [page.getByRole('main'), page.getByRole('banner')])
      expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)
  }
  await fits()
  await openSettings(page, '设置')
  await expect(rowOn(page, '剧本存放')).toContainText('还剩 860 MB，共 995 GB')
  await expect(rowOn(page, '剧本存放')).toContainText('快满了')
  await fits()
  await openSettings(page, '主机')

  await page.unroute('**/api/host')
  await page.route('**/api/host', (route) => route.abort())
  await refreshUntil(page, page.getByRole('main'), '读取失败')
  await page.unroute('**/api/host')
  await refreshUntil(page, state(page), '还没有写过剧本')
  await expect(page.getByText('读取失败')).toBeHidden()
  await openSettings(page, '设置')
  await expect(rowOn(page, '剧本存放')).toContainText('还剩')
  await expect(rowOn(page, '剧本存放')).not.toContainText('快满了')
})

test('能马上备份一次，和剧本在同一块硬盘上时一直提醒', async ({ host }) => {
  const { page, call } = await host.owner()
  await page.goto('/settings/preferences')
  const backup = rowOn(page, '自动备份')
  await expect(backup).toContainText('备份和剧本在同一块硬盘上')
  await expect(backup).toContainText('要换位置，请在主机那台电脑上的 Plume 里打开这一页')
  await backup.getByRole('button', { name: '立即备份' }).click()
  await expect(backup).toContainText(/今天 \d\d:\d\d/)
  await expect(backup).toContainText('备份和剧本在同一块硬盘上')
  const { last, directory } = (await call(api.hostStatus)).backup
  expect(last).toMatchObject({ directory, missingImages: 0 })
  await expect(backup).toContainText(directory)
})

test('备份没有做成时，管理员在别的页面也看得到原因和最近一次成功的时间，做成了就消失', async ({ host }) => {
  const { page, call } = await host.owner()
  const answer = await call(api.hostStatus)
  const at = (day: number, hour: number, second = 0) => new Date(2026, 11, day, hour, 0, second).toISOString()
  const NAS = `/Volumes/${'资料备份/'.repeat(20)}`
  answer.backup = {
    directory: NAS,
    isSameDisk: false,
    isRunning: false,
    last: { at: at(29, 3), directory: '/Users/plume/plume/backups', missingImages: 2, damagedScripts: [] },
    failure: { at: at(30, 3), reason: `找不到备份位置 ${NAS}，那块硬盘或 NAS 可能没有连上。` },
  }
  await page.clock.install({ time: new Date(at(30, 12)) })
  await page.route('**/api/host', (route) => route.fulfill({ json: answer }))
  await page.setViewportSize({ width: 960, height: 760 })
  await page.goto('/')
  const notice = page.getByRole('status').filter({ hasText: '备份没有做成' })
  await expect(notice).toContainText('找不到备份位置')
  await expect(notice).toContainText('最近一次做成是昨天 03:00')
  expect(await notice.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)
  await notice.getByRole('link', { name: '去看看' }).click()

  const backup = rowOn(page, '自动备份')
  await expect(backup).toBeInViewport()
  await expect(notice).toBeHidden()
  await expect(backup).toContainText('昨天 03:00，在原来的位置 /Users/plume/plume/backups')
  await expect(backup).toContainText('今天 03:00 没有做成：找不到备份位置')
  await expect(backup).toContainText('有 2 张图片在主机上找不到或者坏了')
  await expect(backup).not.toContainText('同一块硬盘')
  expect(await page.getByRole('main').evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)

  answer.backup.isRunning = true
  await page.clock.fastForward(5_000)
  await expect(backup.getByRole('button', { name: '正在备份…' })).toBeDisabled()
  answer.backup.isRunning = false
  answer.backup.last = { at: at(30, 12, 5), directory: NAS, missingImages: 0, damagedScripts: [] }
  answer.backup.failure = null
  await page.clock.fastForward(1_000)
  await expect(backup).toContainText('今天 12:00')
  await expect(backup).not.toContainText('没有做成')
  await expect(backup).not.toContainText('C 盘')

  // 主机看不出 D 盘和 C 盘是不是同一块硬盘，要请人确认。
  answer.backup.directory = answer.backup.last.directory = 'D:\\Plume 备份'
  await page.clock.fastForward(5_000)
  await expect(backup).toContainText('C 盘、D 盘常常是同一块硬盘')
  await page.getByRole('link', { name: '项目' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
  await expect(notice).toBeHidden()
})

test('有剧本坏了时，管理员在别的页面也看得到是哪几份；在「设置」页说清楚怎么找回来', async ({ host }) => {
  const { page, call } = await host.owner()
  const answer = await call(api.hostStatus)
  const last = { at: new Date().toISOString(), directory: '/Volumes/备份', missingImages: 0 }
  answer.backup = { ...answer.backup, last: { ...last, damagedScripts: ['第一集'] } }
  await page.route('**/api/host', (route) => route.fulfill({ json: answer }))
  await page.goto('/')
  const notice = page.getByRole('status').filter({ hasText: '打不开' })
  await expect(notice).toContainText('「第一集」的内容坏了，打不开。')
  await notice.getByRole('link', { name: '去看看' }).click()
  const backup = rowOn(page, '自动备份')
  await expect(backup).toContainText('「第一集」的内容坏了，打不开。以前的备份都先留着，没有清理。')
  await expect(backup).toContainText('选「从备份恢复」')

  answer.backup.last!.damagedScripts = ['甲', '乙', '丙', '丁', '戊'].map((name) => `${name}${'很长的名字'.repeat(12)}`)
  await page.setViewportSize({ width: 960, height: 760 })
  await page.goto('/')
  await expect(notice).toContainText(/「丙[^」]+」等 5 份剧本的内容坏了/)
  await expect(notice).not.toContainText('「丁')
  expect(await notice.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)
})

test('在主机那台电脑的应用里能换备份的位置，选的地方不行时说明原因', async ({ host }) => {
  const { page } = await host.owner()
  await pretendApp(page, { isHost: true })
  await page.goto('/settings/preferences')
  const change = rowOn(page, '自动备份').getByRole('button', { name: '换个位置…' })
  await change.click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual(['换备份位置'])
  await page.evaluate(() => {
    window.plume!.chooseBackupPlace = () => Promise.reject(new Error('iCloud 云盘会把剧本传到公司外面。'))
  })
  await change.click()
  await expect(page.getByText('iCloud 云盘会把剧本传到公司外面。')).toBeVisible()

  const { page: elsewhere } = await host.owner()
  await pretendApp(elsewhere, { isHost: false })
  await elsewhere.goto('/settings/preferences')
  const backup = rowOn(elsewhere, '自动备份')
  await expect(backup).toContainText('要换位置，请在主机那台电脑上的 Plume 里打开这一页')
  await expect(backup.getByRole('button', { name: '换个位置…' })).toBeHidden()
})
