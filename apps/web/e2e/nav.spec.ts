import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { openScript, scriptBar } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const nav = (page: Page) => page.getByRole('navigation', { name: '主导航' })
/** 亮着的那一项。 */
const open = (page: Page) => nav(page).locator('[aria-current=page]')
const pill = (page: Page) => nav(page).locator('[data-pill]')

test('打开剧本，导航栏还在，「项目」亮着，剧本自己的一栏在它下面', async ({ host }) => {
  const id = await host.script(small('甲'))
  const { page } = await host.owner()
  await openScript(page, id)
  await expect(nav(page).getByRole('link')).toHaveText(['项目', '成品', '回收站', '团队'])
  await expect(open(page)).toHaveText('项目')
  const bar = scriptBar(page)
  await expect(bar.getByRole('heading', { name: '出游' })).toBeVisible()
  const [above, below] = [await page.getByRole('banner').boundingBox(), await bar.boundingBox()]
  expect(below!.y).toBe(above!.y + above!.height)
  // 外观、设置、头像在导航栏里，剧本那一栏不再放一份。
  for (const name of ['切换到深色', '老张，外观设置']) await expect(page.getByRole('button', { name })).toHaveCount(1)
  await expect(page.getByRole('link', { name: '设置', exact: true })).toHaveCount(1)

  // 手机上一行放不下，剧本名还在，右边的按钮划得到。
  await page.setViewportSize({ width: 375, height: 700 })
  await expect(bar.getByRole('heading', { name: '出游' })).toBeInViewport({ ratio: 1 })
  await bar.getByRole('button', { name: '提交批准' }).scrollIntoViewIfNeeded()
  await expect(bar.getByRole('button', { name: '提交批准' })).toBeInViewport({ ratio: 1 })

  await nav(page).getByRole('link', { name: '成品' }).click()
  await expect(page.getByRole('heading', { name: '成品' })).toBeVisible()
  await expect(open(page)).toHaveText('成品')
})

test('在哪一页哪一项就亮着，底色跟着过去；在设置里都不亮，回来还是原来那个视图', async ({ host }) => {
  const id = await host.script(small('甲'))
  const { page, call } = await host.owner()
  const { projectId } = await call(api.script, { params: { id } })
  /** 底色和亮着的那一项差多少。 */
  const gap = async () => {
    const [under, tab] = [await pill(page).boundingBox(), await open(page).boundingBox()]
    return Math.abs(under!.x - tab!.x) + Math.abs(under!.width - tab!.width)
  }
  await page.goto(`/projects/${projectId}`)
  await expect(open(page)).toHaveText('项目')
  await expect.poll(gap).toBeLessThan(1)
  await nav(page).getByRole('link', { name: '团队' }).click()
  await expect(page.getByRole('heading', { name: '团队' })).toBeVisible()
  await expect(open(page)).toHaveText('团队')
  await expect.poll(gap).toBeLessThan(1)
  await page.setViewportSize({ width: 800, height: 700 })
  await expect.poll(gap).toBeLessThan(1)

  await openScript(page, id, 'table')
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect(page.getByRole('link', { name: '返回创作' })).toBeVisible()
  await expect(open(page)).toHaveCount(0)
  await expect(pill(page)).toHaveCount(0)
  await page.getByRole('link', { name: '返回创作' }).click()
  await expect(scriptBar(page).getByRole('button', { name: '分镜表' })).toHaveAttribute('aria-current', 'page')
})
