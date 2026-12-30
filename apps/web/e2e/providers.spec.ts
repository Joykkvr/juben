import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { modelOf, providerOf, refuses, says } from '../../server/test/fake-ai.ts'
import type { Answer } from '../../server/test/fake-ai.ts'
import { addAi, held, KEY, test } from './fakes.ts'
import { expect } from './host.ts'
import { openSettings } from './settings.ts'

const formOn = (page: Page) => {
  const dialog = page.getByRole('dialog')
  return {
    dialog,
    name: dialog.getByLabel('名称', { exact: true }),
    url: dialog.getByLabel('接口地址'),
    key: dialog.getByLabel('API 密钥'),
    list: dialog.getByRole('button', { name: '获取模型' }),
    test: dialog.getByRole('button', { name: '测试连接' }),
    model: (id: string) => dialog.getByRole('button', { name: id, exact: true }),
    save: dialog.getByRole('button', { name: /^(添加|保存修改)$/ }).last(),
    problem: dialog.getByRole('alert'),
  }
}
const lists =
  (...names: string[]): Answer =>
  (response) =>
    response.end(JSON.stringify({ data: names.map((id) => ({ id })) }))

test('加一家：密钥填错看得到原因，也不会存；改对以后读出模型来选，密钥再也看不到', async ({ host, ai }) => {
  const { page, call } = await host.owner()
  ai.always((response, asked) => {
    if (asked.authorization !== `Bearer ${KEY}`) return refuses(401, { error: { message: '密钥不对' } })(response)
    return asked.path.endsWith('/models')
      ? lists('便宜的', '写得好的', 'text-embedding-3')(response, asked)
      : says('好')(response, asked)
  })
  await page.goto('/')
  await openSettings(page, '供应商')
  await expect(page.getByText('还没有供应商。')).toBeVisible()
  await page.getByRole('link', { name: '添加供应商' }).click()
  await page.getByRole('button', { name: '自定义供应商' }).click()
  const { dialog, name, url, key, list, model, save, problem } = formOn(page)
  await save.click()
  await expect(problem).toHaveCount(4)

  await name.fill('公司的')
  // 连着后面那一截抄来的也认。
  await url.fill(`${ai.url}/chat/completions`)
  await key.fill('sk-wrong')
  await list.click()
  await expect(problem.filter({ hasText: '没有读到模型：' })).toContainText('接口说：密钥不对')
  await dialog.getByText('手动添加模型').click()
  await dialog.getByLabel('模型编号').fill('写手')
  await dialog.getByLabel('模型编号').press('Enter')
  await save.click()
  await expect(problem.filter({ hasText: '没有保存：' })).toContainText('接口说：密钥不对')
  expect(await call(api.providers)).toEqual([])

  await key.fill(KEY)
  await list.click()
  await expect(model('便宜的')).toHaveAttribute('aria-pressed', 'false')
  // 不是写文字的先收着。
  await expect(model('text-embedding-3')).toHaveCount(0)
  await dialog.getByText('还有 1 个不像写文字的，也列出来').click()
  await expect(model('text-embedding-3')).toBeVisible()
  await model('写得好的').click()
  await model('写手').click()
  await dialog.getByLabel('写得好的 的别名').fill('主力')
  await dialog.getByLabel('写得好的 的输入单价').fill('4')
  await dialog.getByLabel('写得好的 的输出单价').fill('16')
  await formOn(page).test.click()
  await expect(dialog.getByText(/^通了，用了 [\d.]+ 秒。$/)).toBeVisible()
  await save.click()
  await expect(page.getByText('加好了「公司的」')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/\/settings\/providers$/)
  const added = { name: '公司的', url: ai.url, hasKey: true, isOn: true }
  const models = [{ id: '写得好的', name: '主力', input: 4, output: 16 }]
  expect(await call(api.providers)).toMatchObject([{ ...added, models }])

  await page.reload()
  await page.getByRole('button', { name: '编辑 公司的' }).click()
  await expect(key).toHaveValue('')
  await expect(key).toHaveAttribute('placeholder', '已经填好，要换才重新填')
  expect(await page.content()).not.toContain(KEY)
})

test('加公司的 Atelier：只抄了 IP 和端口也行，后面那一截自己补上', async ({ host, ai }) => {
  const { page, call } = await host.owner()
  ai.always((response, asked) =>
    asked.path.endsWith('/models') ? lists('写手')(response, asked) : says('好')(response, asked),
  )
  await page.goto('/settings/providers/new')
  await page.getByRole('main').getByRole('button', { name: 'Atelier 网关' }).click()
  const { url, key, list, model, save } = formOn(page)
  const { host: machine } = new URL(ai.url)
  await expect(key).toHaveAttribute('placeholder', '管理 Atelier 的人给你的那一把')
  await url.fill(machine)
  await key.fill(KEY)
  await expect(url).toHaveValue(`http://${machine}/gateway/v1/openai`)
  await list.click()
  await model('写手').click()
  await save.click()
  await expect(page.getByText('加好了「Atelier 网关」')).toBeVisible()
  expect((await call(api.providers))[0]!.url).toBe(`http://${machine}/gateway/v1/openai`)
})

test('改一家：只换模型不用再填密钥，换地址就要；从备份恢复以后，看得到哪一家没有密钥', async ({ host, ai }) => {
  await addAi(host, ai)
  ai.always((response, asked) =>
    asked.path.endsWith('/models') ? lists('便宜的')(response, asked) : says('好')(response, asked),
  )
  const { page, call } = await host.owner()
  await page.goto('/settings/providers')
  const edit = page.getByRole('button', { name: '编辑 写作接口' })
  await edit.click()
  const { dialog, url, list, model, save, problem } = formOn(page)
  await list.click()
  await model('便宜的').click()
  await model('写手').click()
  await save.click()
  await expect(page.getByText('改好了')).toBeVisible()
  expect((await call(api.providers))[0]!.models.map(({ id }) => id)).toEqual(['便宜的'])

  await edit.click()
  await url.fill('https://ai.example.com/v1')
  await save.click()
  await expect(problem).toHaveText('换了接口地址，要重新填密钥')
  expect((await call(api.providers))[0]!.url).toBe(ai.url)
  await dialog.getByRole('button', { name: '取消' }).click()

  const saved = await call(api.providers)
  const json = saved.map((provider) => ({ ...provider, hasKey: false }))
  await page.route('**/api/ai/providers', (route) => route.fulfill({ json }))
  await page.reload()
  await expect(edit).toContainText('写作接口')
  await expect(page.getByText('没有密钥')).toBeVisible()
})

test('保存的时候先不让改；没收到主机的回话，不说没有存', async ({ host, ai }) => {
  await addAi(host, ai)
  const { page } = await host.owner()
  await page.goto('/settings/providers')
  await page.getByRole('button', { name: '编辑 写作接口' }).click()
  const { name, key, save, problem } = formOn(page)
  const slow = held(refuses(404, { error: { message: '没有这个模型' } }))
  ai.next(slow.answer)
  await key.fill(KEY)
  await save.click()
  for (const field of [name, key]) await expect(field).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(name).toBeVisible()
  slow.release()
  await expect(problem).toHaveText('没有保存：AI 接口说：没有这个模型')

  await page.route('**/api/ai/providers/*', (route) => route.abort())
  await save.click()
  await expect(problem).toContainText('没有收到主机的回话，不知道存好没有')
})

test('关掉的收起来，不再用它写；打开、删掉都行，能按名字找', async ({ host, ai }) => {
  const first = await addAi(host, ai)
  const { page, call } = await host.owner()
  ai.always(says('好'))
  await call(api.addProvider, { body: providerOf(ai.url, { name: '备用', models: [modelOf('另一个')] }) })
  await page.goto('/settings/providers')
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name })
  await expect(row('写作接口')).toContainText('未用过')
  await page.getByLabel('查找供应商').fill('备')
  await expect(row('写作接口')).toHaveCount(0)
  await expect(row('备用')).toBeVisible()
  await page.getByLabel('查找供应商').fill('')

  await page.getByRole('switch', { name: '启用 写作接口' }).click()
  const closed = page.getByText('已关闭的供应商 1')
  await expect(closed).toBeVisible()
  await expect(row('写作接口')).toBeHidden()
  expect((await call(api.ai)).models.map(({ name }) => name)).toEqual(['另一个'])
  await closed.click()
  await page.getByRole('switch', { name: '启用 写作接口' }).click()
  await expect(closed).toHaveCount(0)

  await page.getByRole('button', { name: '编辑 写作接口' }).click()
  await formOn(page).dialog.getByRole('button', { name: '删除' }).click()
  await expect(page.getByText('删除「写作接口」？')).toBeVisible()
  await page.getByRole('dialog').last().getByRole('button', { name: '删除' }).click()
  await expect(row('写作接口')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await call(api.providers)).map(({ id }) => id)).not.toContain(first.id)
})

test('同一个模型有两家：能换先后；欠费的先不用，换另一家写，充了值再恢复', async ({ host, ai }) => {
  await addAi(host, ai)
  const id = await host.script('小兔子在台面上拆快递。', '小熊拆快递')
  const { page, call } = await host.owner()
  await page.goto('/settings/routes')
  const main = page.getByRole('main')
  await expect(main).toContainText('现在每个模型都只有一家供应商')

  ai.always(says('好'))
  await call(api.addProvider, {
    body: providerOf(ai.url, { name: '备用', models: [modelOf('写手', { input: 1, output: 2 })] }),
  })
  await page.reload()
  const order = main.getByRole('list', { name: '写手 的供应商顺序' }).getByRole('listitem')
  await expect(order).toHaveText([/写作接口/, /备用/])
  await expect(main).toContainText('当前走 写作接口')
  await main.getByRole('button', { name: '把 备用 提前' }).click()
  await expect(order).toHaveText([/备用/, /写作接口/])
  await expect(main).toContainText('当前走 备用')

  ai.next(refuses(402, { error: { message: 'Insufficient Balance' } }))
  await call(api.writeStoryboard, { params: { id }, body: { segments: 2, note: '' } })
  await expect
    .poll(async () => (await call(api.providers)).find(({ name }) => name === '备用')?.fault?.kind)
    .toBe('balance')
  await page.reload()
  await expect(main.getByRole('status')).toContainText('备用 欠费，已从 1 条路由摘除')
  await expect(main).toContainText('当前走 写作接口')
  await main.getByRole('button', { name: '恢复 备用' }).click()
  await expect(main.getByRole('status')).toHaveCount(0)
  await expect(main).toContainText('当前走 备用')

  await main.getByRole('combobox', { name: '写手 的路由方式' }).click()
  await page.getByRole('option', { name: '最便宜' }).click()
  await expect(order).toHaveText([/1.*2.*备用/, /未计价.*写作接口/])
})
