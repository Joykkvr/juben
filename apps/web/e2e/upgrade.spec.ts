import type { Upgrade } from '@juben/contract'
import { api } from '@juben/contract'
import type { ShellBridge } from '@juben/shell'
import type { Page } from '@playwright/test'
import { expect, test } from './host.ts'
import type { Host } from './host.ts'

const MARK = 'PLUMEUP1'

/** 替主机回答「现在是哪一版、放了哪个升级包」。null 是主机正在重新启动，连不上。 */
async function answerFor(page: Page, first: Upgrade) {
  const fake = { state: first as Upgrade | null, installs: 0 }
  await page.route('**/api/upgrade', (route) => (fake.state ? route.fulfill({ json: fake.state }) : route.abort()))
  await page.route('**/api/upgrade/install', (route) => {
    fake.installs++
    fake.state = { ...fake.state!, status: 'installing', reason: null }
    return route.fulfill({ json: fake.state })
  })
  return fake
}

/** 让页面以为自己在 Plume 应用里。叫外壳做的事都记在 window.asked 里，升级由测试决定进度和结果。 */
const pretendApp = (page: Page, about: Partial<ShellBridge> = {}) =>
  page.addInitScript((overrides) => {
    const asked: string[] = []
    const plume: ShellBridge = {
      target: 'darwin-arm64',
      version: '0.0.1',
      shell: 'old',
      isHost: false,
      upgrade: (onProgress) => new Promise((_done, fail) => Object.assign(window, { onProgress, fail })),
      join: (link) => Promise.resolve(void asked.push(link)),
      chooseAgain: () => Promise.resolve(void asked.push('重新选择')),
      ...overrides,
    }
    Object.assign(window, { plume, asked })
  }, about)

const versionOf = async (host: Host) => (await (await host.owner()).call(api.upgrade)).version
const NEW = '99.0.0'
const pack = (version: string, shell = 'new') => ({ version, installers: [{ target: 'darwin-arm64', shell }] })

test('放升级包：放错文件马上说明，坏掉的由主机说明，原来的版本不受影响', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/')
  await page.getByRole('link', { name: '升级' }).click()
  await expect(page.getByRole('heading', { name: `主机现在是 ${await versionOf(host)}` })).toBeVisible()
  const file = page.getByLabel('升级包', { exact: true })
  await file.setInputFiles({ name: 'Plume.dmg', mimeType: '', buffer: Buffer.from('安装包') })
  await expect(page.getByText('这不是升级包')).toBeVisible()
  await file.setInputFiles({ name: 'Plume.upgrade', mimeType: '', buffer: Buffer.from(`${MARK}没下载完`) })
  await expect(page.getByText('升级包不完整，请重新拿一份')).toBeVisible()
  await expect(page.getByText('有新版时，把升级包放到下面。')).toBeVisible()

  // 拖进来也行。
  await page.getByText('把升级包拖到这里').evaluate((target) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['拖错的'], '剧本.md'))
    target.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  })
  await expect(page.getByText('这不是升级包')).toHaveCount(2)
})

test('管理员点升级：没换成时说明原因，可以再试；换好以后页面自己换成新的', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.owner()
  const ready: Upgrade = { version, package: pack(NEW), status: 'ready', reason: null }
  const fake = await answerFor(page, ready)
  await page.goto('/upgrade')
  const start = async () => {
    await page.getByRole('button', { name: `升级到 ${NEW}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: '升级' }).click()
    await expect(page.getByRole('heading', { name: '正在升级主机' })).toBeVisible()
  }
  await start()
  // 等的时候按 Esc 也不会回到旧页面上。
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: '正在升级主机' })).toBeVisible()
  fake.state = { ...ready, reason: '硬盘空间不够，请清理以后再试。' }
  await expect(page.getByRole('heading', { name: '没有升级成' })).toBeVisible()
  await expect(page.getByRole('alertdialog')).toContainText('硬盘空间不够')
  await page.getByRole('button', { name: '知道了' }).click()
  await expect(page.getByText('上次没有升级成：硬盘空间不够')).toBeVisible()

  await start()
  expect(fake.installs).toBe(2)
  fake.state = null
  await page.waitForTimeout(2500)
  await expect(page.getByRole('heading', { name: '正在升级主机' })).toBeVisible()
  const reloaded = page.waitForEvent('load')
  fake.state = { version: NEW, package: pack(NEW), status: 'current', reason: null }
  await reloaded
  await expect(page.getByRole('heading', { name: `主机现在是 ${NEW}` })).toBeVisible()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  // 主机给的页面还是旧的，也只刷新这一次，不会一直刷新下去。
  let loads = 0
  page.on('load', () => loads++)
  await page.getByRole('link', { name: '成员' }).click()
  await expect(page.getByRole('heading', { name: '成员' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(loads).toBe(0)
})

test('主机升级以后，开着的列表页自己换成新的；正在填东西时先不动', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.member('小林')
  const fake = await answerFor(page, { version, package: null, status: 'current', reason: null })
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

test('用应用的人：外壳旧了才出现「升级这台电脑」，显示进度，没装成时说明原因', async ({ host }) => {
  const version = await versionOf(host)
  const { page } = await host.member('观众', 'viewer')
  const fake = await answerFor(page, { version, package: pack(version), status: 'current', reason: null })
  await pretendApp(page)
  await page.goto('/')
  await page.getByRole('button', { name: '升级这台电脑' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '升级' }).click()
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

  // 主机还没升级、外壳没有变、主机上没有给这种电脑的安装包，都不用装。
  const others: Upgrade['package'][] = [pack(NEW), pack(version, 'old'), { version, installers: [] }, null]
  for (const next of others) {
    fake.state = { ...fake.state!, package: next }
    await page.reload()
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    await expect(page.getByRole('button', { name: /升级/ })).toBeHidden()
  }
})

test('主机自己的应用、比主机还新的应用，都不用另外升级', async ({ host }) => {
  const version = await versionOf(host)
  for (const about of [{ isHost: true }, { version: NEW }]) {
    const { page } = await host.member('小林')
    await answerFor(page, { version, package: pack(version), status: 'current', reason: null })
    await pretendApp(page, about)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    await expect(page.getByRole('button', { name: /升级/ })).toBeHidden()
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
