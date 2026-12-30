import { api } from '@juben/contract'
import { modelOf, providerOf, refuses, says, uses } from '../../server/test/fake-ai.ts'
import { addAi, test, written } from './fakes.ts'
import { expect } from './host.ts'

const STORY = '小兔子在台面上拆快递，掉出一个小汤圆。'

test('用量：花了多少、写了几次、失败几次；点标签只看它的，网址刷新还在；点一行打开剧本', async ({ host, ai }) => {
  await addAi(host, ai, [modelOf('写手', { input: 1_000, output: 2_000 })])
  const [first, second] = [await host.script(STORY, '小熊拆快递'), await host.script(STORY, '雪夜归人')]
  const { page, call } = await host.owner()
  const lin = await host.member('小林')
  const write = async (who: typeof lin, id: string) => {
    const before = (await call(api.usage, { body: { scope: 'team', range: 'all' } })).totals.count
    await who.call(api.writeStoryboard, { params: { id }, body: { segments: 2, note: '' } })
    const count = async () => (await call(api.usage, { body: { scope: 'team', range: 'all' } })).totals.count
    await expect.poll(count).toBe(before + 1)
  }
  await page.goto('/settings/usage')
  await expect(page.getByText('这一段时间没有用 AI 写过。')).toBeVisible()
  ai.always(uses(1_000, 2_000, written(2)))
  await write({ page, call }, first)
  ai.always(refuses(404, { error: { message: '没有这个模型' } }))
  await write(lin, second)

  await page.reload()
  const main = page.getByRole('main')
  const rows = main.getByRole('region', { name: '任务' }).locator('tbody').getByRole('row')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('小熊拆快递')
  await expect(rows).toContainText('¥5.00')
  await main.getByRole('radio', { name: '团队' }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('失败')
  await expect(main).toContainText('50.0%')
  await expect(main).toContainText('活跃成员2 / 2')

  await main.getByRole('button', { name: '只看成员：小林' }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('雪夜归人')
  await page.reload()
  await expect(rows).toHaveCount(1)
  await main.getByRole('button', { name: '不再只看成员：小林' }).click()
  await expect(rows).toHaveCount(2)
  await main.getByRole('radio', { name: '失败' }).click()
  await expect(rows).toHaveCount(1)

  // 编辑只看得到自己的。
  await lin.page.goto('/settings/usage?scope=team')
  await expect(lin.page.getByRole('main').getByRole('radio', { name: '团队' })).toHaveCount(0)
  const own = lin.page.getByRole('region', { name: '任务' }).locator('tbody').getByRole('row')
  await expect(own).toHaveCount(1)
  await own.click({ position: { x: 5, y: 5 } })
  await expect(lin.page).toHaveURL(`${host.url}/scripts/${second}`)
})

test('没有填单价的写着「未计价」；换了供应商，当时用的是哪一家还看得到', async ({ host, ai }) => {
  const provider = await addAi(host, ai)
  const id = await host.script(STORY, '小熊拆快递')
  const { page, call } = await host.owner()
  await call(api.writeStoryboard, { params: { id }, body: { segments: 2, note: '' } })
  const count = async () => (await call(api.usage, { body: { scope: 'mine', range: 'all' } })).totals.count
  await expect.poll(count).toBe(1)
  ai.always(says('好'))
  await call(api.addProvider, { body: providerOf(ai.url, { name: '备用' }) })
  await call(api.removeProvider, { params: { id: provider.id } })
  await page.goto('/settings/usage')
  const row = page.getByRole('region', { name: '任务' }).locator('tbody').getByRole('row')
  await expect(row).toContainText('未计价')
  await expect(row).toContainText('写作接口')
  await expect(page.getByRole('main')).toContainText('没有填单价的算不出花了多少')
})
