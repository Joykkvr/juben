import { api } from '@juben/contract'
import { openScript, scriptBar } from './editor.ts'
import { expect, OWNER_KEY, test } from './host.ts'
import { small } from './samples.ts'

test('第一次设置团队，邀请同事，同事打开链接就进来', async ({ host }) => {
  const { page: owner } = await host.stranger()
  await owner.goto(`/owner#${OWNER_KEY}`)
  await owner.getByLabel('团队名').fill('青禾')
  await owner.getByRole('button', { name: '开始使用' }).click()
  await expect(owner.getByRole('alert')).toHaveText('名字不能为空')
  await owner.getByLabel('你的名字').fill('老张')
  await owner.getByRole('button', { name: '开始使用' }).click()

  await owner.getByRole('link', { name: '团队' }).click()
  await owner.getByRole('button', { name: '邀请成员' }).click()
  await owner.getByLabel('名字').fill('小林')
  await owner.getByRole('button', { name: '生成邀请链接' }).click()
  const link = new URL(await owner.getByLabel('邀请链接').first().inputValue())
  await owner.getByRole('button', { name: '复制' }).first().click()
  await expect(owner.getByText('已复制')).toBeVisible()

  const { page: colleague } = await host.stranger()
  await colleague.goto(link.pathname + link.hash)
  await expect(colleague.getByRole('heading')).toHaveText('加入「青禾」')
  await colleague.getByRole('button', { name: '加入' }).click()
  await expect(colleague.getByRole('button', { name: '新建项目' })).toBeVisible()

  // 同一个链接第二次就不能用了。
  const { page: other } = await host.stranger()
  await other.goto(link.pathname + link.hash)
  await other.getByRole('button', { name: '加入' }).click()
  await expect(other.getByText('这个邀请码已经用过了')).toBeVisible()
})

test('只读的人看不到会改内容的入口', async ({ host }) => {
  await host.script(small('甲'))
  const { page } = await host.member('观众', 'viewer')
  await page.goto('/')
  await expect(page.getByText('1 份剧本')).toBeVisible()
  await expect(page.getByRole('button', { name: '新建项目' })).toBeHidden()
  await expect(page.getByRole('link', { name: '回收站' })).toBeHidden()
  await page.goto('/members')
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
})

test('主机没开时说清楚，开了以后能重试', async ({ host }) => {
  const { page } = await host.member('小林')
  // 页面文件先打开过，再让接口连不上。
  await page.route('**/api/me', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '连不上主机' })).toBeVisible()
  await page.unroute('**/api/me')
  await page.getByRole('button', { name: '再试一次' }).click()
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
  expect(await host.owner().then(({ call }) => call(api.members))).toHaveLength(2)
})

test('主机就是这台电脑时，断了网也照样能用', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await page.getByRole('button', { name: '新建项目' }).first().click()
  await page.getByLabel('项目名').fill('断网时建的')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: /断网时建的/ })).toBeVisible()
})

test('窗口窄、一起写的人多，两栏都放得下', async ({ host }) => {
  const id = await host.script(small('甲'), '第一季第三集之小猫丁和朋友们坐火车去很远的海边看日出')
  const { page } = await host.owner()
  const others = await Promise.all(['小林', '阿青', '小陈', '老李', '阿紫'].map((name) => host.member(name)))
  // 有新版时又多一个按钮。
  const now = await (await host.owner()).call(api.upgrade)
  const newer = { ...now, package: { version: '99.10.10', installers: [] }, status: 'ready' }
  await page.route('**/api/upgrade', (route) => route.fulfill({ json: newer }))
  await Promise.all([page, ...others.map((other) => other.page)].map((one) => openScript(one, id)))
  await expect(page.getByLabel(/^在线/)).toContainText('+2')
  await page.setViewportSize({ width: 1100, height: 760 })
  const [top, bar] = [page.getByRole('banner'), scriptBar(page)]
  for (const one of [top, bar]) expect(await one.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0)
  expect((await bar.getByRole('heading').boundingBox())!.width).toBeGreaterThan(120)
  await expect(top.getByRole('button', { name: '更新到 99.10.10' })).toBeInViewport({ ratio: 1 })
  for (const name of ['评论', '版本', '导出', '提交批准'])
    await expect(bar.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
})
