import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { expect, test } from './host.ts'
import { small } from './samples.ts'
import { openSettings } from './settings.ts'

const main = (page: Page) => page.getByRole('main')
const toggle = (page: Page) => main(page).getByRole('switch', { name: '允许本机 Agent 读写剧本' })
const card = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true })

/** 像 Agent 那样，照复制出来的地址和钥匙，问有哪些剧本。 */
function ask(copied: string): Promise<Response> {
  const [url] = /http:\/\/127\.0\.0\.1:\d+\/mcp\/[\w-]+/.exec(copied)!
  const [authorization] = /Bearer [\w-]+/.exec(copied)!
  const params = { name: 'list_scripts', arguments: {} }
  return fetch(url, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
  })
}

test('打开以后，照复制的命令就能读到剧本，页面上看得出连上了；关掉就连不上', async ({ host }) => {
  await host.script(small('甲'), '出游')
  const { page } = await host.owner()
  await page.context().grantPermissions(['clipboard-read'])
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await page.goto('/')
  await openSettings(page, 'Agent 连接')
  await expect(toggle(page)).not.toBeChecked()
  await expect(card(page, 'Claude Code')).toHaveCount(0)

  await toggle(page).click()
  await expect(main(page).getByRole('status')).toHaveText('0 个已连接，改的都算「老张」的')
  for (const name of ['Claude Code', 'Codex', 'Cursor', 'TRAE', 'WorkBuddy'])
    await expect(card(page, name).getByText('等待连接')).toBeVisible()
  await card(page, 'TRAE').getByRole('button', { name: '复制配置' }).click()
  expect(JSON.parse(await copied())).toHaveProperty(['mcpServers', 'plume', 'url'], `${host.url}/mcp/trae`)
  await card(page, 'Claude Code').getByRole('button', { name: '复制命令' }).click()
  const command = await copied()
  expect(command).toMatch(/^claude mcp add /)
  expect(await (await ask(command)).text()).toContain('出游')
  await expect(card(page, 'Claude Code').getByText('已连接 · 今天')).toBeVisible({ timeout: 10_000 })
  await expect(main(page).getByRole('status')).toHaveText('1 个已连接，改的都算「老张」的')

  await main(page).getByRole('button', { name: '可用工具' }).click()
  await expect(main(page).getByText('edit_script')).toBeVisible()

  await toggle(page).click()
  await expect(card(page, 'Claude Code')).toHaveCount(0)
  expect((await ask(command)).status).toBe(403)
})

test('点一下就替 Codex 写好配置；没装的说清楚；只能粘贴的没有「写入配置」', async ({ host }) => {
  const { page, call } = await host.owner()
  await call(api.updateAgent, { body: { isOn: true } })
  await page.goto('/settings/agent')
  const codex = card(page, 'Codex')
  const write = codex.getByRole('button', { name: '写入配置' })
  await write.click()
  await expect(codex.getByRole('alert')).toHaveText('没找到 Codex（~/.codex），请先安装，打开一次再来')
  await mkdir(join(host.home, '.codex'))
  await write.click()
  await expect(codex.getByText('已写入')).toBeVisible()
  await expect(codex.getByRole('alert')).toHaveCount(0)
  await expect(write).toHaveCount(0)
  expect(await readFile(join(host.home, '.codex', 'config.toml'), 'utf8')).toContain(`${host.url}/mcp/codex`)
  for (const name of ['Claude Code', 'TRAE', 'WorkBuddy'])
    await expect(card(page, name).getByRole('button', { name: '写入配置' })).toHaveCount(0)
})

test('可以只让它读写勾中的项目', async ({ host }) => {
  const { page, call } = await host.owner()
  const { id } = await call(api.createProject, { body: { name: '清河小馆' } })
  await call(api.createProject, { body: { name: '小熊快递' } })
  await call(api.updateAgent, { body: { isOn: true } })
  const allowed = async () => (await call(api.agent)).projects
  await page.goto('/settings/agent')
  const all = main(page).getByRole('switch', { name: '允许访问全部项目' })
  const box = (name: string) => main(page).getByRole('checkbox', { name, exact: true })
  await expect(all).toBeChecked()
  await expect(box('清河小馆')).toHaveCount(0)
  await all.click()
  await box('清河小馆').click()
  await expect(box('清河小馆')).toBeChecked()
  expect(await allowed()).toEqual([id])
  await page.reload()
  await expect(box('清河小馆')).toBeChecked()
  await expect(box('小熊快递')).not.toBeChecked()
  await all.click()
  await expect(box('清河小馆')).toHaveCount(0)
  expect(await allowed()).toBeNull()
})

test('在别的电脑上只看得到开没开，说清楚到哪里改', async ({ host }) => {
  const { page, call } = await host.owner()
  const state = await call(api.updateAgent, { body: { isOn: true } })
  await page.route('**/api/agent', (route) => route.fulfill({ json: { ...state, isHere: false, apps: [] } }))
  await page.goto('/settings/agent')
  await expect(toggle(page)).toBeChecked()
  await expect(toggle(page)).toBeDisabled()
  await expect(main(page).getByRole('status')).toHaveText('开着。要到主机那台电脑上，打开这一页才能改')
  await expect(main(page).getByRole('switch')).toHaveCount(1)
})
