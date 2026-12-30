import { setTimeout as wait } from 'node:timers/promises'
import { api } from '@juben/contract'
import type { Page } from '@playwright/test'
import { refuses, says } from '../../server/test/fake-ai.ts'
import type { Answer } from '../../server/test/fake-ai.ts'
import { caret, editorOf, inputMethod, openScript, textOf } from './editor.ts'
import { held, KEY, sectionOn, test, written } from './fakes.ts'
import type { FakeAi } from './fakes.ts'
import { expect } from './host.ts'
import type { Host } from './host.ts'
import { small } from './samples.ts'

const STORY = '小兔子在台面上拆快递，掉出一个小汤圆。'

/** 管理员已经填好接口，建好一份只有小故事的剧本。 */
async function ready(host: Host, ai: FakeAi, markdown = STORY): Promise<string> {
  const owner = await host.owner()
  ai.always(says('好'))
  await owner.call(api.updateAiSettings, { body: { connection: { url: ai.url, key: KEY, model: '写手' } } })
  ai.always(says(written(2)))
  return host.script(markdown, '小熊拆快递')
}

/** 等第几次问送到，返回发过去的全部文字。提示出现时，主机可能还没问出去。填接口时试的那次也算。 */
async function lastAsked(ai: FakeAi, times: number): Promise<string> {
  await expect.poll(() => ai.asked.length).toBe(times)
  return ai.asked
    .at(-1)!
    .body!.messages.map(({ content }) => content)
    .join('\n')
}

/** 「AI 写作」页上的框和按钮。 */
const formOn = (page: Page) => {
  const [endpoint, guide] = [sectionOn(page, '文字 AI 接口'), sectionOn(page, '写作要求')]
  return {
    url: endpoint.getByLabel('接口地址'),
    key: endpoint.getByLabel('密钥'),
    model: endpoint.getByLabel('模型', { exact: true }),
    save: endpoint.getByRole('button', { name: '保存' }),
    problem: page.getByRole('main').getByRole('alert'),
    guide: guide.getByLabel('写作要求'),
    saveGuide: guide.getByRole('button', { name: '保存' }),
  }
}
const lists =
  (...names: string[]): Answer =>
  (response) =>
    response.end(JSON.stringify({ data: names.map((id) => ({ id })) }))

const button = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'AI 写分镜' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'AI 写分镜' })
const writing = (page: Page) => page.getByRole('status').filter({ hasText: 'AI 正在写' })
const start = async (page: Page) => {
  await button(page).click()
  await dialog(page).getByRole('button', { name: '开始写' }).click()
  await expect(dialog(page)).toBeHidden()
}

test.describe('「AI 写作」页', () => {
  test('填错密钥看得到原因，也不会存；改对以后存下，密钥再也看不到', async ({ host, ai }) => {
    const { page, call } = await host.owner()
    ai.always((response, asked) => {
      if (asked.authorization !== `Bearer ${KEY}`) return refuses(401, { error: { message: '密钥不对' } })(response)
      return asked.path.endsWith('/models') ? lists('便宜的', '写得好的')(response, asked) : says('好')(response, asked)
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'AI 写作' }).click()
    const { url, key, model, save, problem } = formOn(page)
    await save.click()
    for (const what of ['接口地址', '密钥', '模型']) await expect(page.getByText(`${what}不能为空`)).toBeVisible()

    // 连着后面那一截抄来的也认。
    await url.fill(`${ai.url}/chat/completions`)
    await key.fill('sk-wrong')
    await model.fill('写手')
    await save.click()
    // 试一次可能要等一会儿，人不一定盯着，所以原因一直留在页面上。
    await expect(problem).toHaveText('没有保存：AI 接口不认这把密钥，请管理员重新填（接口说：密钥不对）')
    expect(await call(api.aiSettings)).toMatchObject({ url: '', hasKey: false })

    await key.fill(KEY)
    await page.getByRole('button', { name: '列出模型' }).click()
    await expect(model).toHaveRole('combobox')
    await model.selectOption('写得好的')
    await save.click()
    await expect(page.getByText('接口通了，已经保存')).toBeVisible()
    await expect(problem).toHaveCount(0)
    await expect(key).toHaveValue('')
    expect(await call(api.aiSettings)).toMatchObject({ url: ai.url, model: '写得好的', hasKey: true })

    await page.reload()
    await expect(url).toHaveValue(ai.url)
    await expect(model).toHaveValue('写得好的')
    await expect(key).toHaveAttribute('placeholder', '已经填好，要换才填')
    expect(await page.content()).not.toContain(KEY)

    // 只换模型，不用再填密钥；换地址就要。
    await model.fill('便宜的')
    await save.click()
    await expect.poll(async () => (await call(api.aiSettings)).model).toBe('便宜的')
    await url.fill('https://ai.example.com/v1')
    await save.click()
    await expect(problem).toHaveText('没有保存：换了接口地址，要重新填密钥')
    expect((await call(api.aiSettings)).url).toBe(ai.url)

    // 从备份恢复以后，地址和模型都在，只差密钥。
    const saved = await call(api.aiSettings)
    await page.route('**/api/ai/settings', (route) => route.fulfill({ json: { ...saved, hasKey: false } }))
    await page.reload()
    await expect(page.getByText('密钥要重新填')).toBeVisible()
  })

  test('列出来的模型里没有现在用的，也还能选它；换了地址或密钥，就不再是那家的模型', async ({ host, ai }) => {
    await ready(host, ai)
    const { page } = await host.owner()
    await page.goto('/ai')
    const { url, key, model } = formOn(page)
    const list = async () => {
      ai.next(lists('甲', '乙'))
      await page.getByRole('button', { name: '列出模型' }).click()
      await expect(model).toHaveRole('combobox')
    }
    await list()
    await expect(model).toHaveValue('写手')
    await expect(model.getByRole('option')).toHaveText(['请选一个', '写手', '甲', '乙'])
    await model.selectOption('乙')
    await key.fill(KEY)
    await expect(model).toHaveRole('textbox')
    await expect(model).toHaveValue('乙')
    await list()
    await url.fill('https://ai.example.com/v1')
    await expect(model).toHaveRole('textbox')
  })

  test('保存时去了别的页面，没存成也看得到原因；存成了，回来就是新的', async ({ host, ai }) => {
    await ready(host, ai)
    const { page } = await host.owner()
    await page.goto('/ai')
    const { url, key, model, save } = formOn(page)
    const leave = () => page.getByRole('link', { name: '项目' }).click()
    const come = () => page.getByRole('link', { name: 'AI 写作' }).click()

    const bad = held(refuses(404, { error: { message: '没有这个模型' } }))
    ai.next(bad.answer)
    await model.fill('写错的')
    await save.click()
    // 等的时候改了也会被存好的换掉，所以先不让改。
    for (const field of [url, key, model]) await expect(field).toBeDisabled()
    await lastAsked(ai, 2)
    await leave()
    bad.release()
    await expect(page.getByText('AI 接口说：没有这个模型')).toBeVisible()

    const good = held(says('好'))
    ai.next(good.answer)
    await come()
    await model.fill('新模型')
    await save.click()
    await lastAsked(ai, 3)
    await leave()
    await come()
    await expect(model).toHaveValue('写手')
    good.release()
    await expect(page.getByText('接口通了，已经保存')).toBeVisible()
    await expect(model).toHaveValue('新模型')
  })

  test('别人换了接口，这边跟着变；正在填的那一项不动', async ({ host, ai }) => {
    await ready(host, ai)
    const { page } = await host.owner()
    const { call } = await host.member('老李', 'admin')
    const change = (url: string, model: string) =>
      call(api.updateAiSettings, { body: { connection: { url, key: KEY, model } } })
    ai.always(says('好'))
    await page.clock.install()
    await page.goto('/ai')
    const { url, model } = formOn(page)
    await expect(url).toHaveValue(ai.url)
    /** 过一会儿再切回这一页，它会重新读一遍。 */
    const comeBack = async () => {
      await page.clock.fastForward(6_000)
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    }

    const moved = ai.url.replace('127.0.0.1', 'localhost')
    await change(moved, '老李换的')
    await comeBack()
    await expect(url).toHaveValue(moved)
    await expect(model).toHaveValue('老李换的')

    await model.fill('我想换的')
    await change(ai.url, '老李又换的')
    await comeBack()
    await expect(url).toHaveValue(ai.url)
    await expect(model).toHaveValue('我想换的')
  })

  test('改写作要求：离开或刷新页面，没保存的还在；下一次写就用上；能恢复默认', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { page, call } = await host.owner()
    await page.goto('/ai')
    const { guide, saveGuide: save } = formOn(page)
    await expect(guide).toHaveValue(/小故事里有谁就写谁/)
    await expect(save).toBeDisabled()
    await expect(page.getByRole('button', { name: '恢复默认' })).toBeHidden()

    await guide.fill('每一格都要下雪')
    await page.getByRole('link', { name: '项目' }).click()
    await page.getByRole('link', { name: 'AI 写作' }).click()
    await expect(guide).toHaveValue('每一格都要下雪')
    await page.reload()
    await expect(guide).toHaveValue('每一格都要下雪')
    expect((await call(api.aiSettings)).isDefaultGuide).toBe(true)
    await save.click()
    await expect(page.getByText('写作要求存好了')).toBeVisible()
    await page.reload()
    await expect(guide).toHaveValue('每一格都要下雪')

    await call(api.writeStoryboard, { params: { id }, body: { segments: 2, note: '' } })
    expect(await lastAsked(ai, 2)).toContain('每一格都要下雪')

    await page.getByRole('button', { name: '恢复默认' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '恢复默认' }).click()
    await expect(guide).toHaveValue(/小故事里有谁就写谁/)
    expect((await call(api.aiSettings)).isDefaultGuide).toBe(true)
  })

  test('改到一半，别人存了新的写作要求：说清楚，由自己选；没真的改过就跟着变', async ({ host, ai }) => {
    await ready(host, ai)
    const { page, call } = await host.owner()
    const lao = await host.member('老李', 'admin')
    const change = (guide: string) => lao.call(api.updateAiSettings, { body: { guide } })
    await change('第一版')
    await page.goto('/ai')
    const { guide, saveGuide: save, problem } = formOn(page)
    await guide.press('x')
    await guide.press('Backspace')
    await change('老李的')
    await page.reload()
    await expect(guide).toHaveValue('老李的')
    await expect(save).toBeDisabled()

    await guide.fill('老李的，我又加一句')
    await expect(problem).toHaveCount(0)
    await change('老李重写的')
    await page.reload()
    await expect(guide).toHaveValue('老李的，我又加一句')
    await expect(problem).toContainText('别人保存过新的')
    await page.getByRole('button', { name: '不改了' }).click()
    await expect(guide).toHaveValue('老李重写的')
    await expect(problem).toHaveCount(0)
    expect((await call(api.aiSettings)).guide).toBe('老李重写的')
  })

  test('保存写作要求时接着打的字还在；太长时说清楚，不会悄悄少一截', async ({ host, ai }) => {
    await ready(host, ai)
    const { page, call } = await host.owner()
    await page.goto('/ai')
    const { guide, saveGuide: save } = formOn(page)
    let release = () => {}
    const isReleased = new Promise<void>((done) => (release = done))
    await page.route('**/api/ai/settings', async (route) => {
      if (route.request().method() === 'PATCH') await isReleased
      await route.continue()
    })
    await guide.fill('每一格都要下雪')
    await save.click()
    await guide.press('End')
    await page.keyboard.type('，还要有猫')
    release()
    await expect(page.getByText('写作要求存好了')).toBeVisible()
    await expect(guide).toHaveValue('每一格都要下雪，还要有猫')
    await expect(save).toBeEnabled()
    expect((await call(api.aiSettings)).guide).toBe('每一格都要下雪')

    const long = '长'.repeat(20_001)
    await guide.fill('')
    await page.keyboard.insertText(long)
    await save.click()
    await expect(page.getByText('写作要求最多 20000 个字')).toBeVisible()
    expect(await guide.inputValue()).toBe(long)
  })

  test('主机升级以后，这一页也自己换成新的；接口填到一半时先不动', async ({ host, ai }) => {
    await ready(host, ai)
    const { page, call } = await host.owner()
    const now = await call(api.upgrade)
    let version = now.version
    await page.route('**/api/upgrade', (route) => route.fulfill({ json: { ...now, version } }))
    await page.clock.install()
    await page.goto('/ai')
    const { model, guide } = formOn(page)
    await guide.fill('每一格都要下雪')
    await model.fill('填到一半')
    await guide.blur()
    let loads = 0
    page.on('load', () => loads++)
    version = '99.0.0'
    const asked = page.waitForResponse('**/api/upgrade')
    await page.clock.fastForward(61_000)
    await asked
    await page.clock.fastForward(1_000)
    await expect(model).toHaveValue('填到一半')
    expect(loads).toBe(0)

    await model.fill('写手')
    await page.clock.fastForward(61_000)
    await expect.poll(() => loads).toBe(1)
    // 改了没保存的写作要求不会丢。
    await expect(guide).toHaveValue('每一格都要下雪')
  })

  test('编辑打不开这一页；窗口最窄时也放得下', async ({ host, ai }) => {
    await ready(host, ai)
    const { page: lin } = await host.member('小林')
    await lin.goto('/ai')
    await expect(lin).toHaveURL(host.url + '/')
    await expect(lin.getByRole('link', { name: 'AI 写作' })).toHaveCount(0)

    const { page } = await host.owner()
    await page.setViewportSize({ width: 960, height: 760 })
    await page.goto('/ai')
    await expect(page.getByLabel('写作要求')).toBeVisible()
    for (const part of [page.getByRole('main'), page.getByRole('banner')])
      expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)
  })
})

test.describe('在剧本里写', () => {
  test('没填接口时只有管理员看得到按钮，点了去填；填好以后编辑也看得到，只读的人看不到', async ({ host, ai }) => {
    const id = await host.script(STORY)
    const [owner, lin, qing] = [await host.owner(), await host.member('小林'), await host.member('阿青', 'viewer')]
    await openScript(lin.page, id)
    await expect(button(lin.page)).toHaveCount(0)
    await openScript(owner.page, id)
    await owner.page.getByRole('banner').getByRole('link', { name: 'AI 写分镜' }).click()
    await expect(owner.page.getByRole('heading', { name: 'AI 写作' })).toBeVisible()
    await expect(sectionOn(owner.page, '文字 AI 接口')).toContainText('还没有填')

    await ready(host, ai)
    await openScript(lin.page, id)
    await expect(button(lin.page)).toBeVisible()
    await qing.page.goto(`/scripts/${id}`)
    await expect(editorOf(qing.page)).toContainText('小兔子')
    await expect(button(qing.page)).toHaveCount(0)
  })

  test('一个人点，两边都看到在写和写好的内容；光标在小故事里接着打字不受影响', async ({ host, ai }) => {
    // 已经有一格，里面还没有镜，不算写过。
    const id = await ready(host, ai, `${STORY}\n\n## A · 空着的`)
    const people = [await host.owner(), await host.member('小林')]
    await Promise.all(people.map(({ page }) => openScript(page, id)))
    const [mine, lins] = people.map(({ page }) => page) as [Page, Page]
    const { answer, release } = held(says(written(3)))
    ai.next(answer)

    await button(lins).click()
    await expect(dialog(lins).getByLabel('写几格')).toHaveValue('2')
    await dialog(lins).getByLabel('写几格').selectOption({ label: '3 格 · 共 45 秒' })
    await dialog(lins).getByLabel('还有什么要求（可以不填）').fill('要下雪')
    await dialog(lins).getByRole('button', { name: '开始写' }).click()
    await expect(dialog(lins)).toBeHidden()
    for (const page of [mine, lins]) {
      await expect(writing(page)).toContainText('小林')
      await expect(button(page)).toBeDisabled()
    }
    const sent = await lastAsked(ai, 2)
    for (const words of [STORY, '要下雪', '正好 3 格']) expect(sent).toContain(words)
    // 写到一半才打开的，也和一直开着的一样。
    await openScript(mine, id)
    await expect(writing(mine)).toContainText('小林')
    // 写的时候自己又加了一格，不算 AI 写的。
    await caret(editorOf(mine).getByText('A · 空着的'))
    await mine.getByRole('button', { name: '新建一格' }).click()
    await mine.keyboard.type('自己加的')
    await expect(editorOf(lins)).toContainText('自己加的')

    await caret(editorOf(lins).locator('p').first())
    await lins.keyboard.type('外面')
    release()
    await expect(editorOf(lins)).toContainText('发布文案')
    await lins.keyboard.type('下着雪。')
    for (const page of [mine, lins]) {
      await expect(page.locator('.shot')).toHaveCount(7)
      await expect.poll(() => textOf(editorOf(page).locator('p').first())).toBe(`${STORY}外面下着雪。`)
      await expect(writing(page)).toBeHidden()
      await expect(button(page)).toBeEnabled()
      await expect(page.getByText('AI 写好了')).toBeVisible()
    }
    await expect(mine.getByRole('contentinfo')).toContainText('5 格 · 7 镜 · 共 45.0 秒')
    const first = editorOf(mine).getByText('C · 厨房 · 第1段')
    await mine.locator('[data-scroller]').evaluate((area) => area.scrollTo(0, area.scrollHeight))
    await expect(first).not.toBeInViewport()
    await mine.getByRole('button', { name: '去看看' }).click()
    await expect(first).toBeInViewport()
  })

  test('已经有分镜时说明会另建一份，写好的在新的那份里，原来的不变', async ({ host, ai }) => {
    const id = await ready(host, ai, `${STORY}\n\n${small('甲乙')}`)
    const { page } = await host.owner()
    await openScript(page, id)
    const before = await textOf(editorOf(page))
    await button(page).click()
    await expect(dialog(page)).toContainText('另建一份')
    await dialog(page).getByRole('button', { name: '开始写' }).click()
    await expect(page.getByRole('heading', { name: '小熊拆快递 第 2 版' })).toBeVisible()
    await expect(page.locator('.shot')).toHaveCount(4)
    await expect(editorOf(page)).toContainText('发布文案')
    await openScript(page, id)
    expect(await textOf(editorOf(page))).toBe(before)
  })

  test('正在拼拼音时写好了，点「去看看」也跳得过去，拼的字还在', async ({ host, ai }) => {
    const id = await ready(host, ai, Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 句。`).join('\n\n'))
    const { page } = await host.owner()
    await openScript(page, id)
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start(page)
    const line = editorOf(page).locator('p').first()
    await caret(line)
    await (await inputMethod(page)).spell('waimian')
    release()
    await page.getByRole('button', { name: '去看看' }).click()
    await expect(editorOf(page).getByText('A · 厨房 · 第1段')).toBeInViewport()
    expect(await textOf(line)).toBe('第 1 句。waimian')
  })

  test('写到一半批准：批准前有提醒；没放进去的原因，编辑和管理员都看得到', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const [{ page }, { page: lin }] = [await host.owner(), await host.member('小林')]
    const { page: qing } = await host.member('阿青', 'viewer')
    await Promise.all([page, lin].map((one) => openScript(one, id)))
    await qing.goto(`/scripts/${id}`)
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start(lin)
    for (const one of [page, lin, qing]) await expect(writing(one)).toBeVisible()
    for (const step of ['提交批准', '批准']) {
      await page.getByRole('banner').getByRole('button', { name: step, exact: true }).click()
      const reminder = page.getByRole('dialog').getByText('AI 正在写')
      await expect(reminder).toHaveCount(step === '批准' ? 1 : 0)
      await page.getByRole('dialog').getByRole('button', { name: step, exact: true }).click()
    }
    await expect(lin.getByText('剧本批准了')).toBeVisible()
    release()
    for (const one of [page, lin])
      await expect(one.getByRole('alert')).toContainText('剧本已经批准了，AI 写的没有放进去')
    await expect(writing(qing)).toBeHidden()
    await expect(qing.getByRole('alert')).toHaveCount(0)
    await expect(qing.getByText('AI 写好了')).toHaveCount(0)
  })

  test('开着弹窗时剧本批准了，弹窗就关掉，退回草稿也不会自己冒出来', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { call } = await host.owner()
    const { page: lin } = await host.member('小林')
    await openScript(lin, id)
    await button(lin).click()
    await call(api.submitScript, { params: { id } })
    await expect(dialog(lin)).toBeVisible()
    await call(api.approveScript, { params: { id } })
    await expect(dialog(lin)).toBeHidden()
    await call(api.reopenScript, { params: { id } })
    // 弹窗开着的话，后面的按钮按角色找不到。
    await expect(button(lin)).toBeEnabled()
  })

  test('主机还没回话时关不掉弹窗，免得以为取消了', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { page } = await host.owner()
    await openScript(page, id)
    let release = () => {}
    const isReleased = new Promise<void>((done) => (release = done))
    await page.route('**/storyboard', async (route) => {
      await isReleased
      await route.continue()
    })
    await button(page).click()
    await dialog(page).getByRole('button', { name: '开始写' }).click()
    await expect(dialog(page).getByRole('button', { name: '取消' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeVisible()
    release()
    await expect(dialog(page)).toBeHidden()
    await expect(page.locator('.shot')).toHaveCount(4)
  })

  test('没写成时编辑看得到原因，能收起；只读的人不用看；再点一次就写好', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { page } = await host.owner()
    const { page: qing } = await host.member('阿青', 'viewer')
    await openScript(page, id)
    await qing.goto(`/scripts/${id}`)
    await expect(editorOf(qing)).toContainText('小兔子')
    ai.next(refuses(400, { error: { message: '余额不足' } }))
    const count = dialog(page).getByLabel('写几格')
    const note = dialog(page).getByLabel('还有什么要求（可以不填）')
    await button(page).click()
    await count.selectOption('3')
    await note.fill('要下雪')
    await dialog(page).getByRole('button', { name: '开始写' }).click()
    const failure = page.getByRole('alert').filter({ hasText: '没有写成' })
    await expect(failure).toContainText('AI 接口说：余额不足')
    await expect(qing.getByRole('alert')).toHaveCount(0)
    await expect(qing.getByText('AI 写好了')).toHaveCount(0)
    // 再点一次，刚才填的还在。
    await button(page).click()
    await expect(count).toHaveValue('3')
    await expect(note).toHaveValue('要下雪')
    await count.selectOption('2')
    await dialog(page).getByRole('button', { name: '取消' }).click()

    await failure.getByRole('button', { name: '知道了' }).click()
    await expect(failure).toBeHidden()
    // 去别的页面再回来、刷新，也不再提。
    await page.getByRole('link', { name: '回到剧本列表' }).click()
    await page.getByRole('link', { name: '小熊拆快递' }).click()
    await expect(button(page)).toBeEnabled()
    await expect(failure).toBeHidden()
    await page.reload()
    await expect(button(page)).toBeEnabled()
    await expect(failure).toBeHidden()

    await start(page)
    await expect(page.locator('.shot')).toHaveCount(4)
    await expect(failure).toBeHidden()
  })

  test('没有小故事时当场说明，弹窗不关，填的要求还在', async ({ host, ai }) => {
    const id = await ready(host, ai, small('甲'))
    const { page } = await host.owner()
    await openScript(page, id)
    await button(page).click()
    await dialog(page).getByLabel('还有什么要求（可以不填）').fill('要下雪')
    await dialog(page).getByRole('button', { name: '开始写' }).click()
    await expect(page.getByText('没有找到小故事。先把它写在剧本开头，再让 AI 写分镜')).toBeVisible()
    await expect(dialog(page).getByLabel('还有什么要求（可以不填）')).toHaveValue('要下雪')
  })

  test('断线时不说「正在写」；主机重启过，也不会误报写好了，可以再写', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { page } = await host.owner()
    await openScript(page, id)
    ai.next(() => {})
    await start(page)
    await expect(writing(page)).toBeVisible()
    await lastAsked(ai, 2)
    await host.stop()
    await expect(page.getByRole('alert')).toContainText('和主机断开了')
    await expect(writing(page)).toBeHidden()
    await host.start()
    await expect(button(page)).toBeEnabled({ timeout: 15_000 })
    await expect(writing(page)).toBeHidden()
    await expect(page.getByText('AI 写好了')).toHaveCount(0)
    await start(page)
    await expect(page.locator('.shot')).toHaveCount(4)
  })

  test('断线时写好的，连上以后内容出现，提示消失', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { page } = await host.owner()
    const wire = await host.wire()
    await openScript(page, id, 'script', wire.url)
    const { answer, release } = held(says(written(2)))
    ai.next(answer)
    await start(page)
    await expect(writing(page)).toBeVisible()
    wire.cut()
    await expect(writing(page)).toBeHidden({ timeout: 15_000 })
    release()
    await wait(500)
    wire.restore()
    await expect(page.locator('.shot')).toHaveCount(4, { timeout: 15_000 })
    await expect(writing(page)).toBeHidden()
  })

  test('窗口最窄、一起写的人多、又有新版的时候，顶栏和弹窗都放得下，剧本名也看得见', async ({ host, ai }) => {
    const id = await ready(host, ai)
    const { page, call } = await host.owner()
    await call(api.updateScript, { params: { id }, body: { title: '很长的名字'.repeat(20) } })
    await call(api.submitScript, { params: { id } })
    const now = await call(api.upgrade)
    const newer = { ...now, package: { version: '99.10.10', installers: [] }, status: 'ready' }
    await page.route('**/api/upgrade', (route) => route.fulfill({ json: newer }))
    const others = await Promise.all(['小林', '阿青', '小陈', '老李'].map((name) => host.member(name)))
    await page.setViewportSize({ width: 960, height: 760 })
    await Promise.all([page, ...others.map((other) => other.page)].map((one) => openScript(one, id)))
    await expect(page.getByLabel(/^在线/).locator('> *')).toHaveCount(4)
    await expect(page.getByRole('button', { name: '升级到 99.10.10' })).toBeVisible()
    await expect(page.getByRole('status').first()).toContainText('已保存')
    expect((await page.getByRole('banner').getByRole('heading').boundingBox())!.width).toBeGreaterThan(40)
    await expect(button(page)).toBeVisible()
    await button(page).click()
    await expect(dialog(page)).toBeVisible()
    // 开着弹窗时，后面的顶栏按角色找不到。
    for (const part of [page.locator('header'), dialog(page)])
      expect(await part.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0)
  })
})
