import type { Page } from '@playwright/test'
import { expect, test } from './host.ts'
import { openScript } from './editor.ts'
import { small } from './samples.ts'

const bar = (page: Page) => page.getByRole('banner')
const pages = (page: Page) => page.getByRole('navigation', { name: '设置' })

test('点齿轮进设置：主机、AI 写作、版本都在里面，顶栏不再单独放', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/')
  for (const name of ['主机', 'AI 写作', '更新', '版本'])
    await expect(bar(page).getByRole('link', { name, exact: true })).toHaveCount(0)
  await bar(page).getByRole('link', { name: '设置' }).click()
  await expect(page.getByRole('heading', { name: '主机状态' })).toBeVisible()
  await expect(pages(page).getByRole('link')).toHaveText(['主机', 'AI 写作', '版本'])
  await pages(page).getByRole('link', { name: 'AI 写作' }).click()
  await expect(page.getByRole('heading', { name: '文字 AI 接口' })).toBeVisible()
  await expect(pages(page).getByRole('link', { name: 'AI 写作' })).toHaveAttribute('aria-current', 'page')
  await pages(page).getByRole('link', { name: '版本' }).click()
  await expect(page.getByRole('heading', { name: '主机现在是' })).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/version$/)
})

test('编辑和只读的人也有齿轮，里面只有版本', async ({ host }) => {
  for (const role of ['editor', 'viewer'] as const) {
    const { page } = await host.member('小林', role)
    await page.goto('/')
    await bar(page).getByRole('link', { name: '设置' }).click()
    await expect(page.getByRole('heading', { name: '主机现在是' })).toBeVisible()
    await expect(pages(page).getByRole('link')).toHaveText(['版本'])
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
    await expect(page.getByText('放更新包')).toHaveCount(0)
    for (const path of ['/settings/host', '/settings/ai', '/host', '/ai']) {
      await page.goto(path)
      await expect(page).toHaveURL(host.url + '/')
    }
  }
})

test('原来的地址还能用：主机更新以后，开着的旧页面会在原来的地址刷新', async ({ host }) => {
  const { page } = await host.owner()
  const moved = { '/host': '/settings/host', '/ai#feishu': '/settings/ai#feishu', '/upgrade': '/settings/version' }
  for (const [from, to] of Object.entries(moved)) {
    await page.goto(from)
    await expect(page).toHaveURL(host.url + to)
  }
})

test('外观按钮一点就在深浅之间换，刷新以后还记得；没有选过时跟着系统', async ({ host }) => {
  const id = await host.script(small('甲'))
  const { page } = await host.owner()
  const shade = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const [light, dark] = ['rgb(242, 242, 243)', 'rgb(10, 10, 11)']
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await bar(page).getByRole('button', { name: '切换到浅色' }).click()
  await expect.poll(shade).toBe(light)
  await page.reload()
  await expect(bar(page).getByRole('button', { name: '切换到深色' })).toBeVisible()
  expect(await shade()).toBe(light)

  // 剧本页也有，换了以后都一样。
  await openScript(page, id)
  await bar(page).getByRole('button', { name: '切换到深色' }).click()
  await expect.poll(shade).toBe(dark)
  await expect(bar(page).getByRole('link', { name: '设置' })).toBeVisible()

  await page.goto('/')
  await bar(page).getByRole('button', { name: '老张，外观设置' }).click()
  await page.getByRole('menuitemcheckbox', { name: '跟随系统' }).click()
  await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(bar(page).getByRole('button', { name: '切换到深色' })).toBeVisible()
  expect(await shade()).toBe(light)
})

test('窗口最窄时、在手机上，设置的每一页都放得下', async ({ host }) => {
  const { page } = await host.owner()
  for (const [width, height] of [
    [960, 600],
    [375, 700],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const path of ['host', 'ai', 'version']) {
      await page.goto(`/settings/${path}`)
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible()
      await expect(page.getByText('正在打开…')).toHaveCount(0)
      for (const part of [page.getByRole('main'), bar(page)])
        expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth), `${width} ${path}`).toBe(0)
      await expect(bar(page).getByRole('link', { name: '设置' })).toBeInViewport({ ratio: 1 })
      for (const link of await pages(page).getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 })
    }
  }
})
