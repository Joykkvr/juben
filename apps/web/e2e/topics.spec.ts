import { api, MAX_TOPICS } from '@juben/contract'
import type { Locator, Page } from '@playwright/test'
import { refuses, says } from '../../server/test/fake-ai.ts'
import { dayAgo, FEISHU, row } from '../../server/test/fake-feishu.ts'
import { editorOf } from './editor.ts'
import { addAi, held, test, written } from './fakes.ts'
import type { FakeAi, FakeFeishu } from './fakes.ts'
import { expect } from './host.ts'
import type { Host } from './host.ts'
import { openSettings } from './settings.ts'

// 选题的日期是北京时间，「今天」要按一样的时区算。
test.use({ timezoneId: 'Asia/Shanghai' })

const STORY = '一只气球自己飘进了厨房，小兔子问它要不要坐一会儿。'

/** 今天两批，昨天一批，都是还没写过的。 */
const rows = () => [
  row('rec1', `${dayAgo(0)} 15:00 第1条`, '晒年终总结', { score: 8 }),
  row('rec2', `${dayAgo(0)} 15:00 第2条`, '堆雪人', { story: STORY }),
  row('rec3', `${dayAgo(0)} 09:00 第1条`, '抢车票'),
  row('rec4', `${dayAgo(1)} 15:00 第1条`, '跨年夜'),
]

/** 两样都填好了，建好一个空的项目，返回它的网址。 */
async function ready(host: Host, ai: FakeAi, feishu: FakeFeishu): Promise<string> {
  const { call } = await host.owner()
  feishu.state.rows = rows()
  await addAi(host, ai)
  await call(api.updateFeishuSettings, { body: FEISHU })
  return `/projects/${(await call(api.createProject, { body: { name: '清河小馆' } })).id}`
}

/** 「插件」里「飞书选题」下面要填的。打开了才有。 */
const formOn = (page: Page) => {
  const part = page.getByRole('main')
  return {
    part,
    appId: part.getByLabel('App ID'),
    secret: part.getByLabel('App Secret'),
    table: part.getByLabel('表格链接'),
    save: part.getByRole('button', { name: '保存' }),
    problem: part.getByRole('alert'),
  }
}

const toggle = (page: Page) => page.getByRole('main').getByRole('switch', { name: '启用飞书选题' })
const openForm = async (page: Page) => {
  await page.goto('/settings/plugins')
  await toggle(page).click()
}

const button = (page: Page) => page.getByRole('main').getByRole('button', { name: '飞书选题', exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: '飞书选题' })
const boxes = (page: Page) => dialog(page).getByRole('checkbox')
const start = (page: Page) => dialog(page).getByRole('button', { name: '开始写' })
const open = async (page: Page, project: string) => {
  await page.goto(project)
  await button(page).click()
}
/** 这个接口的请求先扣着，返回怎么放行。 */
async function hold(page: Page, url: string, method: string): Promise<() => void> {
  let release = () => {}
  const isReleased = new Promise<void>((done) => (release = done))
  await page.route(url, async (route) => {
    if (route.request().method() === method) await isReleased
    await route.continue()
  })
  return () => release()
}
/** 这个接口下一次请求，主机照做，但是回话丢在路上。 */
const loseReply = (page: Page, url: string, method: string) => {
  let isLost = false
  return page.route(url, async (route) => {
    if (isLost || route.request().method() !== method) return route.fallback()
    isLost = true
    await route.fetch()
    await route.abort()
  })
}
const overflow = (part: Locator) => part.evaluate((one) => one.scrollWidth - one.clientWidth)
/** 项目里的一份剧本。 */
const scriptOn = (page: Page, title: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: title })

test.describe('设置里填飞书表格', () => {
  test('填错了看得到原因，也不会存；改对以后说出读到几条，密钥再也看不到', async ({ host, feishu }) => {
    feishu.state.rows = rows()
    const { page, call } = await host.owner()
    await openForm(page)
    const { part, appId, secret, table, save, problem } = formOn(page)
    await expect(part).toContainText('还没有填')
    await save.click()
    for (const what of ['App ID', 'App Secret']) await expect(part.getByText(`${what} 不能为空`)).toBeVisible()
    await expect(part.getByText('表格链接不能为空')).toBeVisible()

    await appId.fill(FEISHU.appId)
    await secret.fill('wrong')
    await table.fill('https://qinghe.feishu.cn/wiki/AbCd1234efGH')
    await save.click()
    await expect(part.getByText('这是知识库里的链接，Plume 读不了')).toBeVisible()
    // 连着后面那一截抄来的也认。
    await table.fill(`${FEISHU.table}?table=tbl1&view=vew2`)
    await save.click()
    await expect(problem).toContainText('没有保存：App Secret 不对')
    expect(await call(api.feishuSettings)).toEqual({ appId: '', table: '', hasSecret: false })

    await secret.fill(FEISHU.secret)
    await save.click()
    await expect(page.getByText('读到了最近 3 天的 4 条选题，已经保存')).toBeVisible()
    expect(await call(api.feishuSettings)).toEqual({ appId: FEISHU.appId, table: FEISHU.table, hasSecret: true })
    await expect(problem).toHaveCount(0)
    await expect(secret).toHaveValue('')
    await expect(table).toHaveValue(FEISHU.table)

    await page.reload()
    await expect(appId).toHaveValue(FEISHU.appId)
    await expect(secret).toHaveValue('')
    await expect(secret).toHaveAttribute('placeholder', '已经填好，要换才填')
    const kept = () => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }])
    expect((await page.content()) + (await page.evaluate(kept))).not.toContain(FEISHU.secret)

    // 只换表格，不用再填密钥；换应用就要。
    await table.fill('https://qinghe.feishu.cn/base/Other')
    await save.click()
    await expect(problem).toContainText('没有保存：找不到这张表格')
    await table.fill(FEISHU.table)
    await appId.fill('cli_other')
    await save.click()
    await expect(problem).toHaveText('没有保存：换了飞书应用，要重新填 App Secret')
    expect((await call(api.feishuSettings)).appId).toBe(FEISHU.appId)
  })

  test('连得上但一条选题都没有，也存下，说清楚可能是为什么', async ({ host }) => {
    const { page, call } = await host.owner()
    await openForm(page)
    const { part, appId, secret, table, save } = formOn(page)
    await appId.fill(FEISHU.appId)
    await secret.fill(FEISHU.secret)
    await table.fill(FEISHU.table)
    await save.click()
    await expect(part.getByRole('status')).toContainText('已经保存，但最近 3 天一条选题都没有读到')
    await expect(part.getByRole('status')).toContainText('高级权限')
    expect(await call(api.feishuSettings)).toMatchObject({ table: FEISHU.table, hasSecret: true })
    // 改了就不再是刚才那次的结果了。
    await table.fill(`${FEISHU.table}x`)
    await expect(part.getByRole('status')).toHaveCount(0)
  })

  test('保存时去了别的页面，也说一声存好了没有、读到几条', async ({ host }) => {
    const { page } = await host.owner()
    await openForm(page)
    const { appId, secret, table, save } = formOn(page)
    await appId.fill(FEISHU.appId)
    await secret.fill(FEISHU.secret)
    await table.fill(FEISHU.table)
    const release = await hold(page, '**/api/feishu/settings', 'PATCH')
    await save.click()
    await page.getByRole('link', { name: '项目' }).click()
    release()
    await expect(page.getByText('已经保存，但最近 3 天一条选题都没有读到')).toBeVisible()
  })

  test('没收到主机的回话，不说没有存；再点一次「保存」就知道了', async ({ host, feishu }) => {
    feishu.state.rows = rows()
    const { page, call } = await host.owner()
    await openForm(page)
    const { part, appId, secret, table, save, problem } = formOn(page)
    await appId.fill(FEISHU.appId)
    await secret.fill(FEISHU.secret)
    await table.fill(FEISHU.table)
    await loseReply(page, '**/api/feishu/settings', 'PATCH')
    await save.click()
    await expect(problem).toHaveText('没有收到主机的回话，不知道存好没有。网好了以后再点一次「保存」。')
    expect(await call(api.feishuSettings)).toMatchObject({ hasSecret: true })
    // 重新看了一眼主机上的，存着的已经是新的了。
    await expect(part).not.toContainText('还没有填')
    await save.click()
    await expect(page.getByText('读到了最近 3 天的 4 条选题，已经保存')).toBeVisible()
    await expect(problem).toHaveCount(0)
  })

  test('怎么弄到这三样，一步一步写着；窗口最窄时也放得下', async ({ host }) => {
    const { page } = await host.owner()
    await page.setViewportSize({ width: 960, height: 760 })
    await openForm(page)
    const { part } = formOn(page)
    // 还没填的时候是展开的。
    const steps = part.locator('ol')
    await expect(steps.getByRole('listitem')).toHaveCount(5)
    for (const words of ['创建企业自建应用', 'bitable:app:readonly', '可用范围', '添加文档应用', '凭证与基础信息'])
      await expect(steps).toContainText(words)
    await expect(part.getByRole('link', { name: '飞书开发者后台' })).toHaveAttribute(
      'href',
      'https://open.feishu.cn/app',
    )
    const main = page.getByRole('main')
    expect(await main.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)
  })
})

test.describe('「飞书选题」', () => {
  test('打开以后、没填好时只有管理员看得到按钮，点了到该填的地方；填好以后编辑也看得到，只读的人看不到；关掉就都没了', async ({
    host,
    ai,
    feishu,
  }) => {
    const { page, call } = await host.owner()
    const project = `/projects/${(await call(api.createProject, { body: { name: '清河小馆' } })).id}`
    const [{ page: lin }, { page: qing }] = [await host.member('小林'), await host.member('阿青', 'viewer')]
    const link = page.getByRole('main').getByRole('link', { name: '飞书选题' })
    // 没有打开过的，项目里看不到。
    await page.goto(project)
    await expect(page.getByRole('button', { name: '新建剧本' })).toBeVisible()
    await expect(link).toHaveCount(0)
    await openSettings(page, '插件')
    await expect(toggle(page)).not.toBeChecked()
    await expect(formOn(page).save).toHaveCount(0)
    await toggle(page).click()
    await expect(formOn(page).save).toBeVisible()

    await page.goto(project)
    await expect(link).toHaveAttribute('title', '先填好热点机器人的飞书表格')
    await link.click()
    await expect(formOn(page).appId).toBeInViewport()

    await call(api.updateFeishuSettings, { body: FEISHU })
    await lin.goto(project)
    await expect(lin.getByRole('button', { name: '新建剧本' })).toBeVisible()
    await expect(button(lin)).toHaveCount(0)
    await page.goto(project)
    await expect(link).toHaveAttribute('title', '先加一家文字 AI 供应商')
    await link.click()
    await expect(page.getByRole('heading', { name: '添加', level: 1 })).toBeVisible()

    await ready(host, ai, feishu)
    await lin.goto(project)
    await expect(button(lin)).toBeVisible()
    await qing.goto(project)
    await expect(qing.getByText('还没有剧本')).toBeVisible()
    await expect(button(qing)).toHaveCount(0)

    await openSettings(page, '插件')
    await toggle(page).click()
    await expect(toggle(page)).not.toBeChecked()
    await expect(formOn(page).save).toHaveCount(0)
    await lin.goto(project)
    await expect(lin.getByRole('button', { name: '新建剧本' })).toBeVisible()
    await expect(button(lin)).toHaveCount(0)
    // 填好的都留着，再打开就能用。
    await toggle(page).click()
    await expect(formOn(page).table).toHaveValue(FEISHU.table)
    await lin.reload()
    await expect(button(lin)).toBeVisible()
  })

  test('按批次列出来；勾两条，剧本列表里从「AI 正在写」变成几格几镜；再打开就标着写过了', async ({
    host,
    ai,
    feishu,
  }) => {
    const project = await ready(host, ai, feishu)
    const { page } = await host.member('小林')
    await open(page, project)
    await expect(dialog(page).getByRole('heading', { level: 3 })).toHaveText(['今天 15:00', '今天 09:00', '昨天 15:00'])
    const items = dialog(page).getByRole('listitem')
    await expect(items).toHaveCount(4)
    await expect(items.nth(0)).toContainText('8 分')
    await expect(items.nth(1)).toContainText(STORY)
    await expect(items.nth(1)).not.toContainText(' 分')
    const video = items.nth(1).getByRole('link', { name: '看原视频' })
    await expect(video).toHaveAttribute('href', 'https://www.example.com/share/video/rec2/?from=1')
    await expect(video).toHaveAttribute('target', '_blank')

    await expect(start(page)).toBeDisabled()
    const { answer, release } = held(says(written(3)))
    ai.next(answer, answer)
    // 点标题也算勾上。
    await dialog(page).getByText('堆雪人', { exact: true }).click()
    await boxes(page).nth(3).check()
    await expect(dialog(page)).toContainText('4 条里勾了 2 条')
    await dialog(page).getByLabel('写几格').selectOption({ label: '3 格 · 共 45 秒' })
    await start(page).click()
    await expect(dialog(page)).toBeHidden()
    await expect(page.getByText('AI 正在写 2 份剧本，一般要两三分钟')).toBeVisible()
    for (const title of ['堆雪人', '跨年夜']) await expect(scriptOn(page, title)).toContainText('AI 正在写')
    release()
    // 不用刷新，自己会变。
    for (const title of ['堆雪人', '跨年夜'])
      await expect(scriptOn(page, title)).toContainText('3 格 · 6 镜 · 45.0 秒', { timeout: 10_000 })
    await expect(page.getByRole('main')).not.toContainText('AI 正在写')

    await button(page).click()
    await expect(boxes(page)).toHaveCount(2)
    await expect(dialog(page)).toContainText('2 条里勾了 0 条')
    // 写过的只留题目，还没写的看得更清楚。
    await expect(items.nth(1)).toContainText('已经写成 堆雪人')
    await expect(items.nth(1)).not.toContainText(STORY)
    await items.nth(1).getByRole('link', { name: '堆雪人' }).click()
    await expect(page.getByRole('heading', { name: '堆雪人' })).toBeVisible()
    for (const words of [STORY, '发布文案', '厨房 · 第3段']) await expect(editorOf(page)).toContainText(words)
  })

  test('只用键盘也能选、能写；勾满 10 条就不能再勾', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    feishu.state.rows = Array.from({ length: MAX_TOPICS + 2 }, (_, i) =>
      row(`rec${i}`, `${dayAgo(1)} 第${i + 1}条`, `第 ${i + 1} 个题目`),
    )
    const { page } = await host.member('小林')
    await page.goto(project)
    await button(page).press('Enter')
    await expect(boxes(page)).toHaveCount(MAX_TOPICS + 2)
    await expect(dialog(page)).toHaveAccessibleDescription(/^热点机器人最近 3 天选的题。/)
    /** 只按 Tab，走到这里。 */
    const goTo = async (part: Locator, key = 'Tab') => {
      for (let times = 0; times < 60; times++) {
        if (await part.evaluate((one) => one === document.activeElement)) return
        await page.keyboard.press(key)
      }
      throw new Error('按 Tab 走不到')
    }
    for (let i = 0; i < MAX_TOPICS; i++) {
      await goTo(boxes(page).nth(i))
      await page.keyboard.press('Space')
    }
    await expect(dialog(page).getByRole('status')).toHaveText('12 条里勾了 10 条，一次最多这么多')
    await expect(boxes(page).last()).toBeDisabled()
    await goTo(boxes(page).first(), 'Shift+Tab')
    await page.keyboard.press('Space')
    await expect(boxes(page).last()).toBeEnabled()
    await goTo(start(page))
    await page.keyboard.press('Enter')
    // 每次同时写 3 份，9 份要写 3 轮。
    await expect(page.getByText('AI 正在写 9 份剧本，每次同时写 3 份，全部写完大约要 9 分钟')).toBeVisible()
  })

  test('别人刚写过的不会再写一份，说清楚；全都写过了就留在弹窗里', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const { call } = await host.owner()
    const { page } = await host.member('小林')
    const write = (...topics: string[]) =>
      call(api.writeTopics, { params: { id: project.split('/').at(-1)! }, body: { topics, segments: 2 } })
    await open(page, project)
    await boxes(page).nth(0).check()
    await write('rec1')
    await start(page).click()
    await expect(dialog(page).getByText('勾的都有人写过了，没有再写一份。')).toBeVisible()
    await expect(dialog(page).getByRole('link', { name: '晒年终总结' })).toBeVisible()
    await expect(boxes(page)).toHaveCount(3)
    await expect(start(page)).toBeDisabled()

    await boxes(page).nth(0).check()
    await expect(dialog(page).getByText('勾的都有人写过了')).toHaveCount(0)
    await boxes(page).nth(1).check()
    await write('rec2')
    await start(page).click()
    await expect(dialog(page)).toBeHidden()
    await expect(page.getByText('AI 正在写 1 份剧本')).toBeVisible()
    await expect(page.getByText('另外 1 条有人写过了，没有再写一份')).toBeVisible()
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3)
  })

  test('读不到时说出原因，改好了点「再试一次」就有；一条都没有也说清楚', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const { page } = await host.member('小林')
    feishu.once('tables', refuses(200, { code: 91403, msg: 'Forbidden' }))
    await open(page, project)
    await expect(dialog(page).getByRole('alert')).toContainText('这张表格没有让这个飞书应用看')
    await expect(start(page)).toHaveCount(0)
    feishu.state.rows = []
    await dialog(page).getByRole('button', { name: '再试一次' }).click()
    await expect(dialog(page)).toContainText('最近 3 天没有选题')
    await expect(dialog(page)).toContainText('高级权限')
  })

  test('主机还没回话时关不掉弹窗；没写成就留着，说出原因，勾的还在', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const { page } = await host.member('小林')
    await open(page, project)
    await boxes(page).nth(0).check()
    await boxes(page).nth(1).check()
    feishu.state.rows.splice(1, 1)
    await host.stop()
    await host.start()
    const release = await hold(page, '**/topics', 'POST')
    await start(page).press('Enter')
    const busy = dialog(page).getByRole('button', { name: '正在建…' })
    await expect(busy).toBeDisabled()
    // 键盘还停在按钮上。
    await expect(busy).toBeFocused()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeVisible()
    release()
    const reason = '有的选题在飞书里找不到了，请重新打开「飞书选题」再选'
    await expect(dialog(page).getByRole('alert')).toHaveText(reason)
    // 提示条会自己消失，点它也不会把弹窗关掉。
    await page.locator('[data-sonner-toast]').getByText(reason).click()
    await expect(dialog(page)).toBeVisible()
    // 飞书里删了的不见了，别的还勾着，接着就能写。
    await expect(boxes(page)).toHaveCount(3)
    await expect(boxes(page).nth(0)).toBeChecked()
    await start(page).click()
    await expect(page.getByText('AI 正在写 1 份剧本，一般要两三分钟')).toBeVisible()
  })

  test('没收到回话，其实已经在写了：列表和弹窗都重新读，不会再写一份', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const { page } = await host.member('小林')
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await open(page, project)
    await boxes(page).nth(1).check()
    await loseReply(page, '**/topics', 'POST')
    await start(page).click()
    await expect(dialog(page).getByRole('alert')).toContainText('没有收到主机的回话，不知道开始写了没有')
    await expect(dialog(page).getByRole('listitem').nth(1)).toContainText('AI 正在写 堆雪人')
    await expect(boxes(page)).toHaveCount(3)
    await expect(start(page)).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(scriptOn(page, '堆雪人')).toContainText('AI 正在写')
    release()
  })

  test('AI 没有写成的，列表里看得出来；只读的人看不到', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const { page } = await host.member('小林')
    const { page: qing } = await host.member('阿青', 'viewer')
    ai.always(refuses(400, { error: { message: '不行' } }))
    await open(page, project)
    await boxes(page).first().check()
    await start(page).click()
    await expect(scriptOn(page, '晒年终总结')).toContainText('AI 没有写成', { timeout: 10_000 })
    await qing.goto(project)
    await expect(scriptOn(qing, '晒年终总结')).toContainText('0 格')
    await expect(qing.getByText('AI 没有写成')).toHaveCount(0)
  })

  test('没有写成的还能再勾，接着写原来那一份', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const { page } = await host.member('小林')
    ai.next(refuses(404, { error: { message: '不行' } }))
    await open(page, project)
    await boxes(page).nth(1).check()
    await start(page).click()
    await expect(scriptOn(page, '堆雪人')).toContainText('AI 没有写成', { timeout: 10_000 })

    await button(page).click()
    const topic = dialog(page).getByRole('listitem').nth(1)
    await expect(topic).toContainText('还没有写成 堆雪人，勾上就接着写这一份')
    await expect(topic).toContainText(STORY)
    await topic.getByRole('checkbox').check()
    await expect(dialog(page).getByRole('status')).toHaveText('4 条里勾了 1 条')
    await start(page).click()
    await expect(scriptOn(page, '堆雪人')).toContainText('2 格 · 4 镜', { timeout: 10_000 })
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1)
  })

  test('飞书来的都当普通文字；小故事再长，窗口最小时按钮也看得到', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    const long = Array.from({ length: 30 }, (_, i) => `第 ${i + 1} 句，<img src=x onerror=alert(1)> **不加粗**。`)
    feishu.state.rows = ['甲', '乙', '丙'].map((name, i) =>
      row(`rec${i}`, `${dayAgo(0)} 15:00 第${i + 1}条`, `<b>${name}</b>`, { story: long.join('\n') }),
    )
    const { page } = await host.member('小林')
    await page.setViewportSize({ width: 960, height: 600 })
    await open(page, project)
    await expect(dialog(page).getByText('<b>甲</b>')).toBeVisible()
    await expect(dialog(page)).toContainText('<img src=x onerror=alert(1)> **不加粗**')
    await expect(start(page)).toBeInViewport({ ratio: 1 })
    for (const part of [page.locator('main'), dialog(page)]) expect(await overflow(part)).toBe(0)
    // 手机上也放得下，按钮自己换行。
    await page.setViewportSize({ width: 375, height: 700 })
    await expect(start(page)).toBeInViewport({ ratio: 1 })
    for (const part of [page.locator('main'), dialog(page)]) expect(await overflow(part)).toBe(0)
  })

  test('题目再长，弹窗和剧本列表里都放得下，看得到状态', async ({ host, ai, feishu }) => {
    const project = await ready(host, ai, feishu)
    feishu.state.rows = [
      row('rec1', `${dayAgo(0)} 15:00 第1条`, '今天的热点题目特别长'.repeat(12)),
      row('rec2', `${dayAgo(0)} 15:00 第2条`, `www.example.com/${'a'.repeat(100)}`),
    ]
    const { page } = await host.member('小林')
    const fits = async (parts: Locator[]) => {
      for (const width of [960, 375]) {
        await page.setViewportSize({ width, height: 700 })
        for (const part of parts) expect(await overflow(part)).toBe(0)
      }
    }
    await open(page, project)
    await expect(boxes(page)).toHaveCount(2)
    const list = dialog(page).getByRole('list').locator('..').locator('..')
    await fits([page.locator('main'), dialog(page), list])
    for (const box of await boxes(page).all()) await box.check()
    await start(page).click()
    await expect(dialog(page)).toBeHidden()
    await fits([page.locator('main')])
    const [tag, time] = [scriptOn(page, '今天的热点').getByText('草稿'), scriptOn(page, '今天的热点').getByText('小林')]
    const [left, right] = [(await tag.boundingBox())!, (await time.boundingBox())!]
    expect(left.x + left.width).toBeLessThan(right.x)
  })
})
