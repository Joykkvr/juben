import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { pretendApp } from './app.ts'
import { expect, test } from './host.ts'
import { openScript } from './editor.ts'
import { small } from './samples.ts'
import { openSettings, rowOn } from './settings.ts'

const bar = (page: Page) => page.getByRole('banner')
const pages = (page: Page) => page.getByRole('navigation', { name: '设置' })

test('点齿轮进设置：供应商、写作要求、用量、主机、版本都在里面，点「返回创作」回到刚才那一页', async ({ host }) => {
  const id = await host.script(small('甲'))
  const { page, call } = await host.owner()
  const { projectId } = await call(api.script, { params: { id } })
  await page.goto(`/projects/${projectId}`)
  for (const name of ['主机', 'AI 写作', '更新', '版本'])
    await expect(bar(page).getByRole('link', { name, exact: true })).toHaveCount(0)
  await bar(page).getByRole('link', { name: '设置' }).click()
  await expect(page.getByRole('heading', { name: '供应商', level: 1 })).toBeVisible()
  const places = ['供应商', '智能路由', '写作要求', '用量', '主机', 'Agent 连接', '插件']
  await expect(pages(page).getByRole('link')).toHaveText([...places, '主机 · 运行中', '设置'])
  for (const name of places) {
    await pages(page).getByRole('link', { name, exact: true }).click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    await expect(pages(page).getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
  }
  await expect(pages(page).getByText('扩展', { exact: true })).toBeVisible()
  await pages(page).getByRole('link', { name: '设置' }).click()
  const parts = ['外观', '存储', '个人', '版本更新']
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(parts)
  await pages(page).getByRole('link', { name: '版本更新' }).click()
  await expect(page.getByRole('main').getByRole('heading', { name: '版本更新' })).toBeInViewport()
  await page.getByRole('link', { name: '返回创作' }).click()
  await expect(page).toHaveURL(`${host.url}/projects/${projectId}`)
})

test('编辑看得到用量和自己的设置，只读的人只有自己的设置，别的地址都打不开', async ({ host }) => {
  const seen = { editor: ['用量', '设置'], viewer: ['设置'] }
  for (const role of ['editor', 'viewer'] as const) {
    const { page } = await host.member('小林', role)
    await page.goto('/')
    await bar(page).getByRole('link', { name: '设置' }).click()
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['外观', '个人', '版本更新'])
    await expect(pages(page).getByRole('link')).toHaveText([...seen[role], '外观', '个人', '版本更新'])
    await expect(page.getByText('由管理员来更新')).toBeVisible()
    await expect(page.getByText('放更新包')).toHaveCount(0)
    const closed = ['providers', 'providers/new', 'routes', 'guide', 'agent', 'plugins', 'topics', 'host']
    for (const path of ['/host', '/ai', ...closed.map((name) => `/settings/${name}`)]) {
      await page.goto(path)
      await expect(page).toHaveURL(host.url + '/')
    }
  }
})

test('原来的地址还能用：主机更新以后，开着的旧页面会在原来的地址刷新', async ({ host }) => {
  const { page } = await host.owner()
  const moved = {
    '/host': '/settings/host',
    '/ai': '/settings/guide',
    '/ai#feishu': '/settings/plugins',
    '/settings/topics': '/settings/plugins',
    '/upgrade': '/settings/preferences#updates',
  }
  for (const [from, to] of Object.entries(moved)) {
    await page.goto(from)
    await expect(page).toHaveURL(host.url + to)
  }
})

test('自己改名字，「团队」页和别人那边都是新的；空着的、太长的不让存', async ({ host }) => {
  const { page, call } = await host.member('小林', 'viewer')
  await page.goto('/')
  await openSettings(page, '设置')
  const name = page.getByRole('textbox', { name: '显示名' })
  const save = page.getByRole('main').getByRole('button', { name: '保存', exact: true })
  await expect(name).toHaveValue('小林')
  await expect(save).toHaveCount(0)
  await name.fill('  ')
  await save.click()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await name.fill('林'.repeat(21))
  await save.click()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  expect((await call(api.me)).user.name).toBe('小林')

  await name.fill('林小满')
  await save.click()
  await expect(page.getByText('名字改好了')).toBeVisible()
  await expect(bar(page).getByRole('button', { name: '林小满，外观设置' })).toBeVisible()
  await expect(save).toHaveCount(0)
  const { page: owner } = await host.owner()
  await owner.goto('/members')
  await expect(owner.getByText('林小满')).toBeVisible()
})

test('开机启动默认关着，在应用里能打开，打不开时说明去哪里开；旧的应用里没有这一项', async ({ host }) => {
  const { page } = await host.owner()
  await pretendApp(page, { isHost: true }, { isNew: true })
  await page.goto('/settings/preferences')
  const row = rowOn(page, '开机启动')
  const toggle = row.getByRole('switch', { name: '开机启动' })
  await expect(toggle).toBeEnabled()
  await expect(toggle).not.toBeChecked()
  await expect(row).toContainText('电脑重启以后要自己打开 Plume，同事才连得上')
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect(row).not.toContainText('同事')
  await toggle.click()
  await expect(toggle).not.toBeChecked()

  await page.evaluate(() => {
    window.plume!.openAtLogin!.turn = () => Promise.reject(new Error('请到这台电脑的系统设置里打开它。'))
  })
  await toggle.click()
  await expect(page.getByText('请到这台电脑的系统设置里打开它。')).toBeVisible()
  await expect(toggle).not.toBeChecked()
  await pages(page).getByRole('link', { name: '这台电脑' }).click()
  await expect(page.getByRole('main').getByRole('heading', { name: '这台电脑' })).toBeInViewport()

  const { page: member } = await host.member('小林', 'viewer')
  await pretendApp(member, {}, { isNew: true })
  await member.goto('/settings/preferences')
  await expect(rowOn(member, '开机启动').getByRole('switch')).not.toBeChecked()
  await expect(rowOn(member, '开机启动')).not.toContainText('同事')

  const { page: old } = await host.owner()
  await pretendApp(old)
  await old.goto('/settings/preferences')
  await expect(rowOn(old, '显示名 同事在剧本、评论和「团队」页看到的名字')).toBeVisible()
  await expect(rowOn(old, '开机启动')).toHaveCount(0)
  await expect(pages(old).getByRole('link', { name: '这台电脑' })).toHaveCount(0)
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

test('主题色：选一个马上变；改颜色先看着，离开没保存就变回去，保存了刷新还在；能另存、能删', async ({ host }) => {
  const { page } = await host.owner()
  const primary = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/settings/preferences')
  const main = page.getByRole('main')
  const theme = (name: string) => main.getByRole('radio', { name, exact: true })
  const lime = await primary()
  await theme('电光紫').click()
  await expect.poll(primary).not.toBe(lime)
  const violet = await primary()
  await page.reload()
  expect(await primary()).toBe(violet)

  const edit = main.getByRole('button', { name: '编辑主题' })
  await edit.click()
  const color = main.getByLabel('主色', { exact: true })
  await color.fill('#ff0000')
  await expect.poll(primary).not.toBe(violet)
  await openSettings(page, '主机')
  await expect.poll(primary).toBe(violet)

  await openSettings(page, '设置')
  await edit.click()
  await color.fill('#ff0000')
  await main.getByRole('button', { name: '另存为新主题' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('名称').fill('电光紫')
  await expect(dialog.getByText('名称已存在')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '创建' })).toBeDisabled()
  await dialog.getByLabel('名称').fill('大红')
  await dialog.getByRole('button', { name: '创建' }).click()
  await expect(theme('大红')).toBeChecked()
  const red = await primary()
  await page.reload()
  expect(await primary()).toBe(red)

  await edit.click()
  await main.getByRole('button', { name: '删除' }).click()
  await dialog.getByRole('button', { name: '删除' }).click()
  await expect(theme('大红')).toHaveCount(0)
  await expect(theme('青柠')).toBeChecked()
  await expect.poll(primary).toBe(lime)
})

test('窗口最窄时、在手机上，设置的每一页都放得下', async ({ host }) => {
  const { page, call } = await host.owner()
  await call(api.updateAgent, { body: { isOn: true } })
  for (const [width, height] of [
    [960, 600],
    [375, 700],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const path of [
      'providers',
      'providers/new',
      'routes',
      'guide',
      'agent',
      'plugins',
      'usage',
      'host',
      'preferences',
    ]) {
      await page.goto(`/settings/${path}`)
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByText('正在打开…')).toHaveCount(0)
      for (const part of [page.getByRole('main'), bar(page)])
        expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth), `${width} ${path}`).toBe(0)
      await expect(bar(page).getByRole('link', { name: '设置' })).toBeInViewport({ ratio: 1 })
      // 手机上左边那一排挪到上面，可以左右划。打开的那一项不用划就看得到。
      await expect(pages(page).locator('[aria-current="page"]')).toBeInViewport({ ratio: 1 })
    }
    await page.goto('/settings/preferences#updates')
    await expect(page.getByRole('main').getByRole('heading', { name: '版本更新' })).toBeInViewport()
  }
})
