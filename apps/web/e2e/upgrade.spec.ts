import type { Upgrade } from '@juben/contract'
import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { pretendApp } from './app.ts'
import { expect, test } from './host.ts'
import type { Host } from './host.ts'
import { rowOn } from './settings.ts'

const MARK = 'PLUMEUP1'

type News = NonNullable<Upgrade['news']>
const NEWS: News = { release: null, done: null, checkedAt: new Date(2026, 11, 30, 9, 5).toISOString(), failure: null }

/** 替主机回答「现在是哪一版、放了哪个更新包、有没有新版」。null 是主机正在重新启动，连不上。 */
async function answerFor(page: Page, first: Upgrade) {
  const fake = {
    state: first as Upgrade | null,
    installs: 0,
    /** 点「检查新版」以后变成什么样。 */
    found: null as Partial<News> | null,
    news: (news: Partial<News>) => (fake.state = { ...fake.state!, news: { ...fake.state!.news!, ...news } }),
  }
  await page.route('**/api/upgrade', (route) => (fake.state ? route.fulfill({ json: fake.state }) : route.abort()))
  await page.route('**/api/upgrade/check', (route) => route.fulfill({ json: fake.news(fake.found ?? {}) }))
  await page.route('**/api/upgrade/install', (route) => {
    fake.installs++
    const state = { ...fake.state!, reason: null }
    const isOnHost = !state.news?.release
    fake.state = isOnHost ? { ...state, status: 'installing' } : { ...state, news: { ...state.news!, done: 0 } }
    return route.fulfill({ json: fake.state })
  })
  return fake
}
/** 导航栏上的更新按钮，正在下载时是进度。 */
const arrow = (page: Page) => page.getByRole('banner').locator('[data-upgrade]')

const versionOf = async (host: Host) => (await (await host.owner()).call(api.upgrade)).version
const NEW = '99.0.0'
const pack = (version: string, shell = 'new') => ({ version, installers: [{ target: 'darwin-arm64', shell }] })

test('放更新包：放错文件马上说明，坏掉的由主机说明，原来的版本不受影响', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/settings/preferences')
  await expect(rowOn(page, `主机现在是 ${await versionOf(host)}`)).toBeVisible()
  // 主机不是用应用打开的，不会自己去看。
  await expect(page.getByText('要在主机那台电脑上手动换成新版')).toBeVisible()
  await expect(page.getByRole('button', { name: '重新检查' })).toHaveCount(0)
  await expect(page.getByText('把更新包拖到这里')).toBeHidden()
  await page.getByText('自己放更新包').click()
  const file = page.getByLabel('更新包', { exact: true })
  await file.setInputFiles({ name: 'Plume.dmg', mimeType: '', buffer: Buffer.from('安装包') })
  await expect(page.getByText('这不是更新包')).toBeVisible()
  await file.setInputFiles({ name: 'Plume.upgrade', mimeType: '', buffer: Buffer.from(`${MARK}没下载完`) })
  await expect(page.getByText('更新包不完整，请重新拿一份')).toBeVisible()

  // 拖进来也行。
  await page.getByText('把更新包拖到这里').evaluate((target) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['拖错的'], '剧本.md'))
    target.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  })
  await expect(page.getByText('这不是更新包')).toHaveCount(2)
})

test('管理员点更新：没换成时说明原因，可以再试；换好以后页面自己换成新的', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.owner()
  const ready: Upgrade = { version, package: pack(NEW), status: 'ready', reason: null, news: NEWS }
  const fake = await answerFor(page, ready)
  await page.goto('/settings/preferences')
  const start = async () => {
    await page.getByRole('button', { name: `更新到 ${NEW}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: '更新' }).click()
    await expect(page.getByRole('heading', { name: '正在更新主机' })).toBeVisible()
  }
  await start()
  // 等的时候按 Esc 也不会回到旧页面上。
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: '正在更新主机' })).toBeVisible()
  fake.state = { ...ready, reason: '硬盘空间不够，请清理以后再试。' }
  await expect(page.getByRole('heading', { name: '没有更新成' })).toBeVisible()
  await expect(page.getByRole('alertdialog')).toContainText('硬盘空间不够')
  await page.getByRole('button', { name: '知道了' }).click()
  await expect(page.getByText('上次没有更新成：硬盘空间不够')).toBeVisible()

  await start()
  expect(fake.installs).toBe(2)
  fake.state = null
  await page.waitForTimeout(2500)
  await expect(page.getByRole('heading', { name: '正在更新主机' })).toBeVisible()
  const reloaded = page.waitForEvent('load')
  fake.state = { version: NEW, package: pack(NEW), status: 'current', reason: null, news: NEWS }
  await reloaded
  await expect(rowOn(page, `主机现在是 ${NEW}`)).toBeVisible()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  // 主机给的页面还是旧的，也只刷新这一次，不会一直刷新下去。
  let loads = 0
  page.on('load', () => loads++)
  await page.getByRole('link', { name: '团队' }).click()
  await expect(page.getByRole('heading', { name: '团队' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(loads).toBe(0)
})

test('有新版才出现「更新」；确认以后在后台下载，照常用；下好了盖住窗口等主机换好', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.owner()
  const current: Upgrade = { version, package: null, status: 'current', reason: null, news: NEWS }
  const fake = await answerFor(page, current)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
  await expect(arrow(page)).toHaveCount(0)

  fake.news({ release: { version: NEW, notes: ['能换外观了。', '设置放到了一起。'], size: 10_407_208 } })
  await page.reload()
  await page
    .getByRole('banner')
    .getByRole('button', { name: `更新到 ${NEW}` })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('listitem')).toHaveText(['能换外观了。', '设置放到了一起。'])
  await expect(dialog).toContainText('从 GitHub 下载 10.4 MB')
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(fake.installs).toBe(0)

  const start = async () => {
    await arrow(page).click()
    await dialog.getByRole('button', { name: '更新' }).click()
    await expect(dialog).toBeHidden()
  }
  await start()
  await expect(arrow(page)).toHaveAccessibleName('正在下载新版 0%')
  fake.news({ done: 0.426 })
  await expect(arrow(page)).toHaveAccessibleName('正在下载新版 42%')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  // 下载的时候照常用。点进度看得到更多。
  await arrow(page).click()
  await expect(page.getByRole('main').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
  await expect(page.getByRole('main')).toContainText(`正在从 GitHub 下载 ${NEW}，一共 10.4 MB`)

  // 没下成：说明原因，箭头还在，不盖住窗口。
  fake.state = { ...fake.news({ done: null }), reason: '从 GitHub 下载新版时一直断线，没有下完。' }
  await expect(page.locator('[data-sonner-toast]')).toContainText('没有更新成：从 GitHub 下载新版时一直断线')
  await expect(page.getByText('上次没有更新成：从 GitHub 下载新版时一直断线')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  await start()
  fake.state = { ...fake.news({ done: null, release: null }), package: pack(NEW), status: 'installing' }
  await expect(page.getByRole('heading', { name: '正在更新主机' })).toBeVisible()
  const reloaded = page.waitForEvent('load')
  fake.state = { ...fake.state, version: NEW, status: 'current' }
  await reloaded
  await expect(rowOn(page, `主机现在是 ${NEW}`)).toBeVisible()
  await expect(arrow(page)).toHaveCount(0)
})

test('设置页上能马上检查一次：没查成说明原因，查到了写明改了什么', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.owner()
  const fake = await answerFor(page, { version, package: null, status: 'current', reason: null, news: NEWS })
  await page.clock.install({ time: new Date(2026, 11, 30, 10, 0) })
  await page.goto('/settings/preferences')
  const main = page.getByRole('main')
  await expect(main).toContainText('已经是最新的，今天 09:05 看过。')
  await expect(main.getByRole('button', { name: '更新' })).toHaveCount(0)

  fake.found = { failure: '连不上 GitHub，看看主机那台电脑能不能上网' }
  await main.getByRole('button', { name: '重新检查' }).click()
  await expect(main).toContainText('检查新版没有成功：连不上 GitHub，看看主机那台电脑能不能上网。')

  fake.found = { failure: null, release: { version: NEW, notes: ['能换外观了。'], size: 227_010_744 } }
  await main.getByRole('button', { name: '重新检查' }).click()
  await expect(main).toContainText(`有新版 ${NEW}，要下载 227 MB。`)
  await expect(main.getByRole('listitem')).toHaveText(['能换外观了。'])
  await expect(arrow(page)).toHaveAccessibleName(`更新到 ${NEW}`)
  await main.getByRole('button', { name: '更新', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText(`更新到 ${NEW}？`)
})

test('用应用的人在设置页看得到这台电脑上的应用是哪一版', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.member('小林')
  const fake = await answerFor(page, { version, package: pack(version), status: 'current', reason: null, news: null })
  await pretendApp(page, { version: '0.0.1' })
  await page.goto('/settings/preferences')
  const main = page.getByRole('main')
  await expect(rowOn(page, '这台电脑上的应用是 0.0.1')).toBeVisible()
  await main.getByRole('button', { name: '更新这台电脑' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
  fake.state = { ...fake.state!, package: null }
  await page.reload()
  await expect(rowOn(page, '这台电脑上的应用是 0.0.1')).toBeVisible()
  await expect(rowOn(page, '这台电脑上的应用是 0.0.1').getByRole('button')).toHaveCount(0)
})

test('主机更新以后，开着的列表页自己换成新的；正在填东西时先不动', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.member('小林')
  const fake = await answerFor(page, { version, package: null, status: 'current', reason: null, news: null })
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('button', { name: '新建项目' }).first().click()
  await page.getByLabel('项目名').fill('写到一半')
  let loads = 0
  page.on('load', () => loads++)
  fake.state = { ...fake.state!, version: NEW }
  const asked = page.waitForResponse('**/api/upgrade')
  await page.clock.fastForward(61_000)
  await asked
  await page.clock.fastForward(1000)
  await expect(page.getByLabel('项目名')).toHaveValue('写到一半')
  expect(loads).toBe(0)

  await page.getByRole('button', { name: '取消' }).click()
  await page.clock.fastForward(61_000)
  await expect.poll(() => loads).toBe(1)
})

test('用应用的人：外壳旧了才出现「更新这台电脑」，显示进度，没装成时说明原因', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.member('观众', 'viewer')
  const fake = await answerFor(page, { version, package: pack(version), status: 'current', reason: null, news: null })
  await pretendApp(page)
  await page.goto('/')
  await page.getByRole('button', { name: '更新这台电脑' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '更新' }).click()
  await expect(page.getByRole('heading', { name: '正在下载新版' })).toBeVisible()
  const report = (done: number) =>
    page.evaluate((value) => (window as unknown as { onProgress(done: number): void }).onProgress(value), done)
  await report(0.42)
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
  await report(1)
  await expect(page.getByRole('heading', { name: '正在安装' })).toBeVisible()
  await page.evaluate(() => (window as unknown as { fail(error: Error): void }).fail(new Error('没有权限换掉旧版。')))
  await expect(page.getByText('没有权限换掉旧版。')).toBeVisible()
  await page.getByRole('button', { name: '知道了' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()

  // 主机还没更新、外壳没有变、主机上没有给这种电脑的安装包，都不用装。
  const others: Upgrade['package'][] = [pack(NEW), pack(version, 'old'), { version, installers: [] }, null]
  for (const next of others) {
    fake.state = { ...fake.state!, package: next }
    await page.reload()
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    await expect(page.getByRole('button', { name: /更新/ })).toBeHidden()
  }
})

test('主机自己的应用、比主机还新的应用，都不用另外更新', async ({ host }) => {
  const version = await versionOf(host)
  for (const about of [{ isHost: true }, { version: NEW }]) {
    const { page } = await host.member('小林')
    await answerFor(page, { version, package: pack(version), status: 'current', reason: null, news: null })
    await pretendApp(page, about)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    await expect(page.getByRole('button', { name: /更新/ })).toBeHidden()
  }
})

test('还没有加入时粘贴邀请链接：浏览器里直接打开，应用里交给外壳', async ({ host }) => {
  const { call } = await host.owner()
  const { links } = await call(api.createMember, { body: { name: '小林', role: 'editor' } })
  const code = links[0]!.split('#')[1]!
  const link = `${host.url}/join#${code}`

  const { page: browser } = await host.stranger()
  await browser.goto('/')
  await browser.getByLabel('邀请链接').fill('http://192.168.1.10:5190')
  await browser.getByRole('button', { name: '加入' }).click()
  await expect(browser.getByRole('alert')).toContainText('这不是邀请链接')

  const { page: app } = await host.stranger()
  await pretendApp(app)
  await app.goto('/')
  await app.getByLabel('邀请链接').fill(`点这个：${link} 7 天内有效`)
  await app.getByRole('button', { name: '加入' }).click()
  await app.getByRole('button', { name: '重新选择这台电脑的用途' }).click()
  await expect
    .poll(() => app.evaluate(() => (window as unknown as { asked: string[] }).asked))
    .toEqual([link, '重新选择'])

  await browser.getByLabel('邀请链接').fill(`点这个：${link} 7 天内有效`)
  await browser.getByRole('button', { name: '加入' }).click()
  await expect(browser.getByRole('heading')).toHaveText('加入「青禾」')
  // 链接用不了时可以换一个。
  await browser.getByRole('link', { name: '换一个邀请链接' }).click()
  await expect(browser.getByRole('heading')).toHaveText('这台电脑还没有加入')
})
