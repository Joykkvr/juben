import { api } from '@juben/contract'
import type { WorkInput } from '@juben/contract'
import { newId } from '@juben/script'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './host.ts'
import type { Host, Person } from './host.ts'
import { small } from './samples.ts'

test.use({ timezoneId: 'Asia/Shanghai' })

/** 抖音里点「复制链接」得到的样子。 */
const SHARED = '7.43 复制打开抖音，看看【清河小馆】好运到了 # 元旦 https://v.douyin.com/iAbC-12_/ 12/30 k@P.xS :5pm'

const film = (title: string, change: Partial<WorkInput> = {}): WorkInput => ({
  title,
  place: `飞书云盘/${title}.mp4`,
  posts: [],
  note: '',
  ...change,
})
const on = (id: string) => ({ params: { id } })

/** 批准好的一份剧本。 */
async function approved(host: Host, title: string): Promise<string> {
  const { call } = await host.owner()
  const id = await host.script(small('甲'), title)
  await call(api.submitScript, on(id))
  await call(api.approveScript, on(id))
  return id
}
const add = ({ call }: Person, ...films: WorkInput[]) =>
  call(api.addWorks, { body: { works: films.map((one) => ({ ...one, id: newId(), scriptId: null })) } })
const saved = async (host: Host) => (await (await host.owner()).call(api.works)).works

const rows = (page: Page) => page.locator('main').getByRole('listitem')
const rowOn = (page: Page, title: string) => rows(page).filter({ hasText: title })
const filter = (page: Page, name: string) =>
  page.getByRole('group', { name: '按状态筛选' }).getByRole('button', { name })
const formOn = (page: Page) => {
  const box = page.getByRole('dialog')
  return {
    box,
    title: box.getByLabel('片名'),
    place: box.getByLabel('成片在哪'),
    platform: (no = 1) => box.getByLabel(`第 ${no} 个平台`, { exact: true }),
    link: (no = 1) => box.getByLabel(`第 ${no} 个平台的链接`),
    date: (no = 1) => box.getByLabel(`第 ${no} 个平台的发布日期`),
    more: box.getByRole('button', { name: '再加一个平台' }),
    note: box.getByLabel('备注'),
    cancel: box.getByRole('button', { name: '取消' }),
    save: box.getByRole('button', { name: '保存' }),
    problem: box.getByRole('alert'),
  }
}
const pasteOn = (page: Page) => {
  const box = page.getByRole('dialog', { name: '从 Excel 粘贴' })
  return {
    open: () => page.getByRole('button', { name: '从 Excel 粘贴' }).click(),
    box,
    text: box.getByRole('textbox', { name: '表格' }),
    films: box.getByRole('listitem'),
    summary: box.getByRole('status'),
    cancel: box.getByRole('button', { name: '取消' }),
    add: box.getByRole('button', { name: /^加 \d+ 部$/ }),
    problem: box.getByRole('alert'),
  }
}
const table = (...lines: string[][]) => lines.map((cells) => cells.join('\t')).join('\n')
/** 真的粘贴，不是一个字一个字打进去。 */
async function paste(field: Locator, text: string): Promise<void> {
  const page = field.page()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate((words) => navigator.clipboard.writeText(words), text)
  await field.focus()
  await page.keyboard.press('ControlOrMeta+v')
}
/** 下一次这样的请求，主机照做，但是回话丢在路上。 */
const loseReply = (page: Page, method: string) => {
  let isLost = false
  return page.route('**/api/works', async (route) => {
    if (isLost || route.request().method() !== method) return route.fallback()
    isLost = true
    await route.fetch()
    await route.abort()
  })
}
/** 下一次加成品的请求先压着，放手以后算没有送到。 */
async function holdAdding(page: Page): Promise<() => void> {
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route('**/api/works', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await held
    await route.abort()
  })
  return letGo
}
const overflow = (part: Locator) => part.evaluate((one) => one.scrollWidth - one.clientWidth)
const toasts = (page: Page) => page.locator('[data-sonner-toast]')
/** 没有另外弹提示。只数一次：toHaveCount 会一直等，等到提示自己消失就算过了。 */
async function noToasts(page: Page): Promise<void> {
  await page.waitForTimeout(300)
  expect(await toasts(page).count()).toBe(0)
}
/** 点弹窗外面。弹窗刚打开的那一下还没开始看点在哪，人也点不了这么快。 */
async function clickOutside(page: Page): Promise<void> {
  await page.waitForTimeout(100)
  await page.mouse.click(20, 400)
}

test('批准了的剧本自己出现，填上成片、再填上平台，一路变成「已发布」', async ({ host }) => {
  const script = await approved(host, '好运')
  const { page } = await host.member('小林')
  await page.goto('/')
  await page.getByRole('link', { name: '成品' }).click()
  const row = rowOn(page, '好运')
  await expect(row).toContainText('待制作')
  await expect(row).toContainText('批准')
  await expect(row.getByRole('link', { name: '剧本在「线上出游远行」' })).toHaveAttribute('href', `/scripts/${script}`)

  await row.getByRole('button', { name: '填成片' }).click()
  const { box, title, place, platform, link, date, more, save } = formOn(page)
  await expect(title).toHaveValue('好运')
  await expect(place).toBeFocused()
  await title.fill('好运到了')
  await place.fill('NAS/成片/好运.mp4')
  await save.click()
  await expect(box).toBeHidden()
  await expect(page.getByText('「好运到了」已出片')).toBeVisible()
  await expect(row).toContainText('已出片')
  await expect(row).toContainText('NAS/成片/好运.mp4')
  await expect(row).toContainText('小林')
  await expect(row.getByRole('link', { name: '剧本在「线上出游远行」' })).toBeVisible()

  // 差什么就从什么填起。
  await row.getByRole('button', { name: '填平台' }).click()
  await expect(platform()).toBeFocused()
  await paste(link(), SHARED)
  await expect(link()).toHaveValue('https://v.douyin.com/iAbC-12_/')
  await expect(platform()).toHaveValue('抖音')
  await date().fill('2020-12-30')
  await more.click()
  await expect(platform(2)).toBeFocused()
  await platform(2).fill('视频号')
  await save.click()
  await expect(page.getByText('「好运到了」已发布')).toBeVisible()
  await expect(row).toContainText('已发布')
  await expect(row).toContainText('2020年12月30日')
  await expect(row).toContainText('视频号')
  const douyin = row.getByRole('link', { name: '抖音' })
  await expect(douyin).toHaveAttribute('href', 'https://v.douyin.com/iAbC-12_/')
  await expect(douyin).toHaveAttribute('target', '_blank')
  await expect(row.getByRole('link', { name: '视频号' })).toHaveCount(0)
})

test('按状态筛选，按名字搜索，数目跟着变；都没有时说清楚', async ({ host }) => {
  const owner = await host.owner()
  const { page } = owner
  await page.goto('/works')
  await expect(page.getByText('还没有成品')).toBeVisible()
  await approved(host, '好运')
  const posts = [{ platform: '抖音', url: '', date: '' }]
  await add(owner, film('回家'), film('好运连连', { posts }), film('年夜饭', { posts }))
  await page.reload()
  await expect(filter(page, '全部')).toHaveText('全部 4')
  await expect(filter(page, '全部')).toHaveAttribute('aria-pressed', 'true')
  // 要动手的在最上面。
  await expect(rows(page)).toHaveText([/好运.*待制作/, /回家.*已出片/, /好运连连.*已发布/, /年夜饭.*已发布/])
  await filter(page, '已发布').click()
  await expect(rows(page)).toHaveText([/好运连连/, /年夜饭/])

  await page.getByLabel('搜索成品').fill('好运')
  await expect(rows(page)).toHaveText([/好运连连/])
  for (const [name, count] of Object.entries({ 全部: 2, 待制作: 1, 已出片: 0, 已发布: 1 })) {
    await expect(filter(page, name)).toHaveText(`${name} ${count}`)
  }
  await filter(page, '已出片').click()
  await expect(page.getByText('「已出片」里没有这个名字的片子')).toBeVisible()
  await page.getByLabel('搜索成品').fill('没有这一部')
  await filter(page, '全部').click()
  await expect(page.getByText('没有找到这个名字的片子')).toBeVisible()
  // 不分大小写，前后的空格不算。
  await add(owner, film('Vlog 第一集'))
  await page.reload()
  await page.getByLabel('搜索成品').fill(' vlog ')
  await expect(rows(page)).toHaveText([/Vlog 第一集/])
  await page.getByLabel('搜索成品').fill(' ')
  await filter(page, '待制作').click()
  await expect(rows(page)).toHaveText([/好运/])
})

test('只读的人什么都看得到，没有能改的按钮；没填的写着「还没填」', async ({ host }) => {
  await approved(host, '好运')
  const place = '飞书云盘 https://example.feishu.cn/file/abc'
  await add(await host.owner(), film('回家', { place, note: '横版' }), film('年夜饭'))
  const { page } = await host.member('阿青', 'viewer')
  await page.goto('/works')
  await expect(rows(page)).toHaveCount(3)
  await expect(rowOn(page, '回家')).toContainText('横版')
  await expect(rowOn(page, '回家').getByRole('link')).toHaveAttribute('href', 'https://example.feishu.cn/file/abc')
  await expect(rowOn(page, '回家')).toContainText('还没填')
  await expect(rowOn(page, '好运')).toContainText('还没填')
  // 位置不是网址的，能复制。
  const buttons = page.locator('main').getByRole('listitem').getByRole('button')
  await expect(buttons).toHaveText(['复制'])
  await page.context().grantPermissions(['clipboard-read'])
  await buttons.click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('飞书云盘/年夜饭.mp4')
  await expect(page.getByRole('button', { name: /加一部|从 Excel 粘贴/ })).toHaveCount(0)
})

test('加一部、改、删掉再撤销，回收站里认得出来', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  await page.getByRole('button', { name: '加一部' }).click()
  const { box, title, place, platform, more, note, save } = formOn(page)
  await expect(title).toBeFocused()
  await title.fill('年夜饭')
  await platform().fill('抖音')
  await save.click()
  const row = rowOn(page, '年夜饭')
  await expect(row).toContainText('已发布')

  const menu = async (item: string) => {
    await page.getByRole('button', { name: '年夜饭 的更多操作' }).click()
    await page.getByRole('menuitem', { name: item }).click()
  }
  // 发了但不知道成片在哪的，从那里填起。
  await row.getByRole('button', { name: '填位置' }).click()
  await expect(place).toBeFocused()
  await page.keyboard.press('Escape')
  await menu('改')
  await expect(platform()).toHaveValue('抖音')
  await place.fill('/Volumes/NAS/年夜饭.mp4')
  await box.getByRole('button', { name: '去掉第 1 个平台' }).click()
  // 至少留一行空的给人填。按钮跟着那一行没了，键盘不能丢。
  await expect(platform()).toHaveValue('')
  await expect(more).toBeFocused()
  await note.fill('横版\n竖版在一起')
  await save.click()
  await expect(row).toContainText('已出片')
  expect(await saved(host)).toMatchObject([{ place: '/Volumes/NAS/年夜饭.mp4', posts: [], note: '横版\n竖版在一起' }])

  await menu('删除')
  await expect(page.getByText('还没有成品')).toBeVisible()
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(row).toBeVisible()
  await menu('删除')
  await page.getByRole('link', { name: '回收站' }).click()
  await expect(rowOn(page, '年夜饭')).toContainText('成品 · ')
  await page.getByRole('button', { name: '彻底删除' }).click()
  await expect(box).toContainText('视频文件不会动')
  await box.getByRole('button', { name: '彻底删除' }).click()
  await expect(page.getByText('回收站是空的')).toBeVisible()
})

test('哪一格不对，就在那一格下面说', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  await page.getByRole('button', { name: '加一部' }).click()
  const { box, title, place, platform, link, date, save, problem } = formOn(page)
  await save.click()
  await expect(problem).toHaveText(['片名不能为空', '成片在哪和发到了哪，至少填一样'])
  await expect(title).toBeFocused()
  // 填了平台，另一格下面的那句也跟着没了。
  await platform().fill('抖音')
  await expect(problem).toHaveText(['片名不能为空'])
  await platform().fill('')
  await title.fill('年夜饭')
  await link().fill('见群里')
  await save.click()
  await expect(problem).toHaveText(['里面没有找到网址，网址是 http 开头的'])
  await expect(link()).toHaveAttribute('aria-invalid', 'true')
  await expect(link()).toHaveAccessibleDescription('里面没有找到网址，网址是 http 开头的')
  // 几样一起不对，都说出来，从最上面的那一格改起。
  await title.fill('')
  await platform().fill('平'.repeat(41))
  await save.click()
  await expect(problem).toHaveText(['片名不能为空', '平台最多 40 个字；里面没有找到网址，网址是 http 开头的'])
  await expect(title).toBeFocused()
  await title.fill('年夜饭')
  await platform().fill('')
  await link().fill('')
  await date().fill('2026-12-30')
  await save.click()
  await expect(problem).toHaveText(['平台不能为空'])
  await expect(platform()).toBeFocused()
  expect(await saved(host)).toEqual([])
  await place.fill('NAS')
  await platform().fill('抖音')
  await save.click()
  await expect(box).toBeHidden()
})

test('链接换成别家的，平台跟着换；自己起的平台名不动', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  await page.getByRole('button', { name: '加一部' }).click()
  const { platform, link } = formOn(page)
  const change = async (url: string) => {
    await link().selectText()
    await paste(link(), url)
  }
  await change(SHARED)
  await change('好运到了 http://xhslink.com/a/AbCd12，复制本条信息')
  await expect(link()).toHaveValue('http://xhslink.com/a/AbCd12')
  await expect(platform()).toHaveValue('小红书')
  await platform().fill('小红书大号')
  await change('https://www.xiaohongshu.com/explore/66f0')
  await expect(platform()).toHaveValue('小红书大号')
  // 自己打的，打完离开这一格时再认。
  await platform().fill('')
  await link().fill('')
  await link().pressSequentially('https://www.example.com/v/1')
  await expect(platform()).toHaveValue('')
  await platform().focus()
  await expect(platform()).toHaveValue('example.com')
})

test('格子里已经有链接，再贴就换成新的；一次贴了几个，另起几行；打字换的，回车也认', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  await page.getByRole('button', { name: '加一部' }).click()
  const { box, title, platform, link, more } = formOn(page)
  await title.fill('好运')
  await paste(link(), SHARED)
  for (const key of ['Home', 'End']) {
    await link().press(key)
    await paste(link(), `好运到了 http://xhslink.com/${key}，复制本条信息`)
    await expect(link()).toHaveValue(`http://xhslink.com/${key}`)
    await expect(platform()).toHaveValue('小红书')
  }
  // 贴的不是链接，就当普通的字。
  await link().fill('')
  await paste(link(), '见群里')
  await expect(link()).toHaveValue('见群里')

  await paste(link(), '抖音 https://v.douyin.com/a/ B站：https://b23.tv/b')
  await expect(link()).toHaveValue('https://v.douyin.com/a/')
  await expect(platform(2)).toHaveValue('B站')
  await expect(link(2)).toHaveValue('https://b23.tv/b')
  await expect(more).toBeVisible()
  await link().fill('https://weibo.com/c')
  await link().press('Enter')
  await expect(box).toBeHidden()
  expect(await saved(host)).toMatchObject([
    {
      posts: [
        { platform: '微博', url: 'https://weibo.com/c' },
        { platform: 'B站', url: 'https://b23.tv/b' },
      ],
    },
  ])
})

test('同名的说一声：等着做的剧本只有一份同名，就算它的成品', async ({ host }) => {
  const owner = await host.owner()
  await approved(host, '好运')
  await approved(host, '拜年')
  await approved(host, '拜年')
  await add(owner, film('回家'))
  const { page } = owner
  await page.goto('/works')
  const { box, title, place, save } = formOn(page)
  for (const [name, hint] of [
    ['好运', '「待制作」里有同名的剧本，加上以后算它的成品'],
    ['拜年', '「待制作」里有几份同名的剧本。照哪一份做的，就关掉这里，点它那一行的「填成片」'],
    ['回家', '清单里已经有一部同名的'],
  ] as const) {
    await page.getByRole('button', { name: '加一部' }).click()
    await title.fill(name)
    await expect(title).toHaveAccessibleDescription(hint)
    await place.fill('NAS')
    await save.click()
    await expect(box).toBeHidden()
  }
  await expect(rows(page)).toHaveText([
    /拜年.*待制作/,
    /拜年.*待制作/,
    /回家.*已出片/,
    /拜年.*已出片/,
    /好运.*已出片.*剧本在/,
    /回家.*已出片/,
  ])
})

test('两个人填同一份剧本：后来的先不存，没动过的几格换成前一个人填的，再点一次就存上', async ({ host }) => {
  const script = await approved(host, '好运')
  const owner = await host.owner()
  const { page } = await host.member('小林')
  await page.goto('/works')
  await expect(rows(page)).toHaveCount(1)
  // 小林眼前的清单已经是旧的了。
  const posts = [{ platform: '抖音', url: 'https://v.douyin.com/a/', date: '2020-12-30' }]
  await owner.call(api.addWorks, { body: { works: [{ ...film('好运', { posts }), id: newId(), scriptId: script }] } })
  await rowOn(page, '好运').getByRole('button', { name: '填成片' }).click()
  const { box, title, place, platform, link, date, note, save, problem } = formOn(page)
  await place.fill('小林的电脑')
  await note.fill('横版')
  await save.click()
  await expect(problem).toHaveText('刚才老张已经填过「好运」了，所以没有保存。清单里能看到填的是什么')
  await expect(box.getByRole('status')).toHaveText(
    '没动过的几格，已经换成老张填的。两个人都填了的留着你写的，老张写的在那一格下面。',
  )
  await expect(title).toHaveValue('好运')
  await expect(place).toHaveValue('小林的电脑')
  await expect(place).toHaveAccessibleDescription('老张写的是「飞书云盘/好运.mp4」')
  await expect(platform()).toHaveValue('抖音')
  await expect(link()).toHaveValue('https://v.douyin.com/a/')
  await expect(date()).toHaveValue('2020-12-30')
  await expect(note).toHaveValue('横版')
  // 原因已经写在弹窗里，不再弹一遍：手机上会挡住按钮。
  await noToasts(page)
  // 填的字还在，点到外面也不关。
  await clickOutside(page)
  await save.click()
  await expect(box).toBeHidden()
  expect(await saved(host)).toMatchObject([
    { place: '小林的电脑', posts, note: '横版', updatedBy: '小林', script: { id: script } },
  ])
})

test('两个人改同一条，平台合在一起；被删掉的说去哪里恢复', async ({ host }) => {
  const owner = await host.owner()
  const at = (platform: string) => ({ platform, url: '', date: '' })
  await add(owner, film('回家', { posts: [at('抖音'), at('快手')], note: '横版' }))
  const { page } = await host.member('小林')
  await page.goto('/works')
  await expect(rows(page)).toHaveCount(1)
  const change = async (input: Partial<WorkInput>) => {
    const [work] = await saved(host)
    const { updatedAt } = work!
    await owner.call(api.updateWork, { ...on(work!.id), body: { ...film('回家', input), updatedAt, editId: newId() } })
  }
  await change({ posts: [at('抖音'), at('快手'), at('B站')], note: '竖版' })
  await page.getByRole('button', { name: '回家 的更多操作' }).click()
  await page.getByRole('menuitem', { name: '改' }).click()
  const { box, platform, more, note, save, problem } = formOn(page)
  // 小林：去掉快手，加上视频号。
  await box.getByRole('button', { name: '去掉第 2 个平台' }).click()
  await more.click()
  await platform(2).fill('视频号')
  await save.click()
  await expect(problem).toHaveText('刚才老张改过这一条，所以没有保存。看一眼现在的，再保存一次')
  await expect(box.getByRole('status')).toHaveText('没动过的几格，已经换成老张填的。发到了哪，两个人填的合在了一起。')
  await expect(note).toHaveValue('竖版')
  for (const [no, name] of ['抖音', 'B站', '视频号'].entries()) await expect(platform(no + 1)).toHaveValue(name)

  // 又被改了一次，照样接得上。
  await change({ posts: [at('抖音')], note: '竖版' })
  await save.click()
  await expect(problem).toContainText('刚才老张改过这一条')
  await save.click()
  await expect(box).toBeHidden()
  const [work] = await saved(host)
  expect(work).toMatchObject({ note: '竖版', updatedBy: '小林' })
  expect(work!.posts.map((post) => post.platform).sort()).toEqual(['抖音', '视频号'].sort())

  await expect(rowOn(page, '回家')).toContainText('视频号')
  await page.getByRole('button', { name: '回家 的更多操作' }).click()
  await page.getByRole('menuitem', { name: '改' }).click()
  await note.fill('还没写完')
  await owner.call(api.trashWork, on(work!.id))
  await save.click()
  await expect(problem).toHaveText('刚才老张把这一条删掉了，所以没有保存。先从回收站里恢复，才能改')
  await expect(note).toHaveValue('还没写完')
})

test('填平台时撞上了，光标留在「保存」上，再按一下回车就存上', async ({ host }) => {
  const owner = await host.owner()
  await add(owner, film('回家'))
  const { page } = await host.member('小林')
  await page.goto('/works')
  await page.getByRole('button', { name: '填平台 回家' }).click()
  const { box, platform, save, problem } = formOn(page)
  await expect(platform()).toBeFocused()
  await platform().fill('抖音')
  const [work] = await saved(host)
  const body = { ...film('回家', { posts: [{ platform: '快手', url: '', date: '' }] }), updatedAt: work!.updatedAt }
  await owner.call(api.updateWork, { ...on(work!.id), body: { ...body, editId: newId() } })
  await save.press('Enter')
  await expect(problem).toContainText('刚才老张改过这一条')
  await expect(platform(2)).toHaveValue('抖音')
  // 光标要是跑到平台那一格，手机上会弹出键盘，挡住说明。
  await expect(save).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(box).toBeHidden()
  expect((await saved(host))[0]!.posts.map((post) => post.platform)).toEqual(['快手', '抖音'])
})

test('没收到主机的回话，不说没有存；再点一次「保存」，不会多出一部', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  await page.getByRole('button', { name: '加一部' }).click()
  const { box, title, place, save, problem } = formOn(page)
  await title.fill('年夜饭')
  await place.fill('NAS')
  await loseReply(page, 'POST')
  await save.click()
  await expect(problem).toHaveText('没有收到主机的回话，不知道存好没有。网好了以后再点一次「保存」。')
  expect(await saved(host)).toHaveLength(1)
  // 清单里那一部就是它自己。
  await expect(page.locator('main').locator('li')).toHaveCount(1)
  await expect(box).not.toContainText('同名')
  await title.fill('年夜饭 改过')
  await save.click()
  await expect(box).toBeHidden()
  await expect(rows(page)).toHaveText([/年夜饭 改过/])
})

test('正在存的时候关不掉；没存成的话，填的、贴的都还在', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  const letGo = await holdAdding(page)
  await page.getByRole('button', { name: '加一部' }).click()
  const { title, place, cancel, save, problem } = formOn(page)
  await title.fill('年夜饭')
  await place.fill('NAS')
  await save.click()
  await expect(save).toHaveText('正在保存…')
  // 再点一次不会存两遍，也关不掉、改不了：关掉也不算取消，改了的存不进去。
  await save.press('Enter')
  await page.keyboard.press('Escape')
  await cancel.press('Enter')
  await expect(title).toHaveAttribute('readonly')
  await title.press('End')
  await page.keyboard.type('又改了')
  letGo()
  await expect(problem).toContainText('没有收到主机的回话')
  await expect(title).toHaveValue('年夜饭')
  await expect(title).not.toHaveAttribute('readonly')
  await cancel.click()

  await page.unrouteAll()
  const letGoAgain = await holdAdding(page)
  const { open, box, text, films, add, cancel: close } = pasteOn(page)
  await open()
  await paste(text, table(['年夜饭', 'NAS']))
  await add.click()
  await expect(box).toContainText('正在加…')
  await page.keyboard.press('Escape')
  await close.press('Enter')
  await expect(text).toHaveAttribute('readonly')
  letGoAgain()
  await expect(problem).toContainText('没有收到主机的回话')
  await expect(films).toHaveCount(1)
  expect(await saved(host)).toEqual([])
})

test('填过东西以后，点到弹窗外面不会关；没填过的会', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  const { box, title, cancel } = formOn(page)
  await page.getByRole('button', { name: '加一部' }).click()
  await clickOutside(page)
  await expect(box).toBeHidden()
  await page.getByRole('button', { name: '加一部' }).click()
  await title.fill('写了很多')
  await clickOutside(page)
  await expect(title).toHaveValue('写了很多')
  await cancel.click()
  await expect(box).toBeHidden()

  const sheet = pasteOn(page)
  await sheet.open()
  await clickOutside(page)
  await expect(sheet.box).toBeHidden()
  await sheet.open()
  await paste(sheet.text, table(['年夜饭', 'NAS']))
  await clickOutside(page)
  await expect(sheet.films).toHaveCount(1)
})

test('日期打错了，不会悄悄记成别的日子', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  await page.getByRole('button', { name: '加一部' }).click()
  const { box, title, platform, date, save } = formOn(page)
  await title.fill('年夜饭')
  await platform().fill('抖音')
  // 年份只写两位：接着打，会变成 2612 年；按方向键去填月份（→），会变成公元 26 年。日子还没到的，也是打错了。
  for (const typed of ['26/12/30', '26→1230', '2062/12/30', '2020/12']) {
    await date().fill('')
    await date().focus()
    const [year, rest] = typed.split('→')
    await page.keyboard.type(year!)
    if (rest) {
      await page.keyboard.press('ArrowRight')
      await page.keyboard.type(rest)
      await expect(date()).toHaveValue('0026-12-30')
    }
    await save.click()
    expect(await date().evaluate((one: HTMLInputElement) => one.validity.valid), typed).toBe(false)
    await expect(box).toBeVisible()
  }
  expect(await saved(host)).toEqual([])
})

test('窗口小、平台多的时候，存不了的原因也看得到', async ({ host }) => {
  const owner = await host.owner()
  const posts = Array.from({ length: 20 }, (_, i) => ({ platform: `平台 ${i + 1}`, url: '', date: '' }))
  await add(owner, film('回家', { posts }))
  const { page } = owner
  for (const [width, height] of [
    [960, 600],
    [375, 667],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto('/works')
    await page.getByRole('button', { name: '回家 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '改' }).click()
    const { link, save, problem } = formOn(page)
    await link(20).fill('见群里')
    await save.click()
    await expect(problem).toHaveText('里面没有找到网址，网址是 http 开头的')
    // 可能差不到一个像素。
    await expect(problem).toBeInViewport({ ratio: 0.9 })
    // 一次贴两个链接，就成了 21 个。
    await paste(link(20), 'https://v.douyin.com/a/ https://b23.tv/b')
    await save.click()
    await expect(problem).toHaveText('一部片子最多填 20 个平台')
    await expect(problem).toBeInViewport({ ratio: 0.9 })
  }
})

test('只用键盘也能填完，关掉以后还在原来的地方', async ({ host }) => {
  await approved(host, '好运')
  const { page } = await host.member('小林')
  await page.goto('/works')
  const button = rowOn(page, '好运').getByRole('button', { name: '填成片' })
  await button.press('Enter')
  const { box, title, link, date, save } = formOn(page)
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('NAS')
  await page.keyboard.press('Shift+Tab')
  await expect(title).toBeFocused()
  // 成片在哪、平台、链接、日期。
  for (const text of ['', '抖音', 'https://v.douyin.com/a/', '2020/12/30']) {
    await page.keyboard.press('Tab')
    if (text) await page.keyboard.type(text)
    if (text.startsWith('http')) await expect(link()).toBeFocused()
  }
  // 年份打完四位自己跳到月份。
  await expect(date()).toHaveValue('2020-12-30')
  // 回车就是保存。
  await link().press('Enter')
  await expect(box).toBeHidden()
  await expect(save).toHaveCount(0)
  await expect(rowOn(page, '好运')).toContainText('已发布')
})

test('从 Excel 粘贴：先看认得对不对，等着做的剧本自动对上；同一张表再贴一次，一部都不会多', async ({ host }) => {
  await approved(host, '好运')
  const { page } = await host.member('小林')
  await page.goto('/works')
  const { open, box, text, films, summary, add, problem } = pasteOn(page)
  await open()
  await expect(text).toBeFocused()
  await expect(add).toBeDisabled()
  // 鼠标点不到，键盘按了也不能有反应。
  await add.press('Enter')
  await text.focus()
  const sheet = table(
    ['片名', '成片在哪', '平台', '链接', '发布日期', '负责人'],
    ['好运', 'NAS/好运.mp4', '', SHARED, '2020/12/30', '小林'],
    ['', '', '小红书', '', '2020/12/29', ''],
    ['年夜饭', 'NAS/年夜饭.mp4', '', '', '', '小林'],
    ['只有名字', '', '', '', '', '小林'],
  )
  await paste(text, sheet)
  await expect(films).toHaveCount(3)
  // 不加的在最前面，贴得多的时候才看得到。
  await expect(films.nth(0)).toContainText('只有名字不加：成片在哪和发到了哪，至少填一样')
  for (const words of [
    '好运',
    '已发布',
    'NAS/好运.mp4',
    // 没写年份的是猜的，链接是从一整段话里找出来的，都要看得到。
    '抖音 2020-12-30 https://v.douyin.com/iAbC-12_/',
    '小红书 2020-12-29',
    '由 2 行合成',
    '「待制作」里有同名的剧本，加上以后算它的成品',
  ]) {
    await expect(films.nth(1)).toContainText(words)
  }
  await expect(films.nth(2)).toHaveText(/年夜饭.*已出片.*NAS\/年夜饭\.mp4$/)
  await expect(summary).toHaveText('认出 3 部，有 1 部不加。没有用到：负责人')
  await expect(problem).toHaveCount(0)
  await add.click()
  await expect(box).toBeHidden()
  await expect(page.getByText('加了 2 部')).toBeVisible()
  await expect(rows(page)).toHaveText([/年夜饭.*已出片/, /好运.*已发布/])
  await expect(rowOn(page, '好运').getByRole('link', { name: '剧本在「线上出游远行」' })).toBeVisible()

  await open()
  await paste(text, sheet)
  await expect(films.nth(0)).toContainText('不加：清单里已经有同名的')
  await expect(summary).toContainText('认出 3 部，有 3 部不加')
  await expect(add).toBeDisabled()
  expect(await saved(host)).toHaveLength(2)
})

test('表头里没有片名那一列，说清楚怎么办', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  const { open, text, films, add, summary } = pasteOn(page)
  await open()
  await paste(text, table(['短剧', '平台', '链接', '发布日期'], ['好运', '抖音', '', '12/30']))
  await expect(films).toHaveText('（没有片名）不加：没有找到片名。有表头的话，要有一列叫「片名」')
  await expect(summary).toHaveText('认出 1 部，有 1 部不加。没有用到：短剧')
  await text.selectText()
  await paste(text, table(['片名', '成片在哪']))
  await expect(summary).toHaveText('认出 0 部。')
  await expect(add).toBeDisabled()
})

test('等着做的剧本有两份同名的，分不清是哪一份，就不连；一份剧本也只连一部', async ({ host }) => {
  await approved(host, '好运')
  await approved(host, '好运')
  await approved(host, '拜年')
  const { page } = await host.owner()
  await page.goto('/works')
  const { open, box, text, films, add } = pasteOn(page)
  await open()
  await paste(text, table(['好运', 'NAS/好运.mp4'], ['拜年', 'NAS/横版'], ['拜年', 'NAS/竖版']))
  const hint = '「待制作」里有同名的剧本'
  await expect(films.nth(1)).toContainText(hint)
  await expect(films.filter({ hasText: hint })).toHaveCount(1)
  await add.click()
  await expect(box).toBeHidden()
  await expect(rows(page)).toHaveText([/好运.*待制作/, /好运.*待制作/, /好运/, /拜年.*剧本在.*横版/, /拜年.*竖版/])
})

test('同一张表同事刚贴过，不会再加一遍：打开时重新读清单，真正加之前再看一眼', async ({ host }) => {
  const owner = await host.owner()
  const { page } = await host.member('小林')
  await page.goto('/works')
  await expect(page.getByText('还没有成品')).toBeVisible()
  const { open, box, text, films, summary, add: button, problem } = pasteOn(page)
  await add(owner, film('年夜饭'))
  await open()
  await paste(text, table(['年夜饭', 'NAS'], ['回家', 'NAS'], ['拜年', 'NAS']))
  await expect(films.nth(0)).toHaveText('年夜饭不加：清单里已经有同名的')
  await expect(button).toHaveText('加 2 部')
  // 看着的时候又有人加了一部。
  await add(owner, film('回家'))
  await button.click()
  await expect(problem).toHaveText('刚才有人改过清单，所以这一次都没有加。看一眼现在要加的几部，再点一次')
  await expect(summary).toContainText('有 2 部不加')
  await expect(button).toHaveText('加 1 部')
  await noToasts(page)
  await button.click()
  await expect(box).toBeHidden()
  expect((await saved(host)).map(({ title }) => title).sort()).toEqual(['回家', '年夜饭', '拜年'].sort())
})

test('贴错了，点「撤销」一次都放进回收站', async ({ host }) => {
  const owner = await host.owner()
  await add(owner, film('回家'))
  const { page } = owner
  await page.goto('/works')
  const { open, box, text, add: button } = pasteOn(page)
  await open()
  await paste(text, table(...Array.from({ length: 30 }, (_, i) => [`第 ${i + 1} 部`, 'NAS'])))
  await button.click()
  await expect(box).toBeHidden()
  await expect(rows(page)).toHaveCount(31)
  await toasts(page).getByRole('button', { name: '撤销' }).click()
  await expect(rows(page)).toHaveText([/回家/])
  await expect(page.getByText('刚加的 30 部已放进回收站')).toBeVisible()
  await page.goto('/trash')
  await expect(rows(page)).toHaveCount(30)
})

test('粘贴时没收到回话，再点一次也不会多；撞上别人刚填的，说清楚，剩下的接着加', async ({ host }) => {
  const script = await approved(host, '好运')
  const owner = await host.owner()
  const { page } = await host.member('小林')
  await page.goto('/works')
  const { open, box, text, films, add, problem } = pasteOn(page)
  await open()
  await paste(text, table(['年夜饭', 'NAS'], ['回家', 'NAS']))
  await loseReply(page, 'POST')
  await add.click()
  await expect(problem).toHaveText('没有收到主机的回话，不知道存好没有。网好了以后再点一次「加 2 部」。')
  expect(await saved(host)).toHaveLength(2)
  await add.click()
  await expect(box).toBeHidden()
  expect(await saved(host)).toHaveLength(2)

  await open()
  await paste(text, table(['好运', '小林的电脑'], ['拜年', 'NAS']))
  await expect(add).toHaveText('加 2 部')
  // 刚看过清单，还没送到主机的那一刻，有人填了。
  let isFilled = false
  await page.route('**/api/works', async (route) => {
    if (!isFilled && route.request().method() === 'POST') {
      isFilled = true
      await owner.call(api.addWorks, { body: { works: [{ ...film('好运'), id: newId(), scriptId: script }] } })
    }
    return route.fallback()
  })
  await add.click()
  await expect(problem).toContainText('刚才老张已经填过「好运」了，所以这一次都没有加')
  // 清单重新读过了，这一部已经标出来。
  await expect(films.nth(0)).toContainText('不加：清单里已经有同名的')
  await expect(add).toHaveText('加 1 部')
  await add.click()
  await expect(box).toBeHidden()
  await expect(rowOn(page, '拜年')).toBeVisible()
  expect(await saved(host)).toHaveLength(4)
})

test('一次贴几百部，按钮一直看得到；超过 500 部说清楚', async ({ host }) => {
  const { page } = await host.owner()
  await page.goto('/works')
  const { open, box, text, films, add, summary } = pasteOn(page)
  await open()
  const many = (count: number) =>
    table(...Array.from({ length: count }, (_, i) => [`第 ${i + 1} 部`, 'NAS'.repeat(50)]))
  await paste(text, many(501))
  await expect(summary).toContainText('一次最多加 500 部，请分几次粘贴')
  await expect(add).toBeDisabled()
  await text.selectText()
  await paste(text, many(500))
  await expect(films).toHaveCount(500)
  for (const [width, height] of [
    [960, 600],
    [375, 700],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect(add).toBeInViewport({ ratio: 1 })
    expect(await overflow(box), `${width}`).toBe(0)
    // 贴得再多，文字框也不会被挤扁。
    expect((await text.boundingBox())!.height).toBeGreaterThan(80)
  }
  await add.click()
  await expect(rows(page)).toHaveCount(500)
})

test('字再长，最小的窗口和手机上都放得下；导航放不下时能左右滑', async ({ host }) => {
  const owner = await host.owner()
  const { page } = owner
  await approved(host, '等着做的片子名字特别长'.repeat(10))
  await add(
    owner,
    film('今天做好的片子名字特别长'.repeat(9), {
      place: `/Volumes/NAS/${'a'.repeat(300)}.mp4`,
      posts: ['抖音', '一个名字特别特别特别特别特别长的平台', '小红书'].map((platform) => ({
        platform,
        url: `https://www.example.com/${'b'.repeat(300)}`,
        date: '2020-12-30',
      })),
      note: `${'c'.repeat(200)}\n第二行`,
    }),
    film('云盘里的', { place: `https://example.feishu.cn/file/${'d'.repeat(300)}` }),
  )
  await page.goto('/works')
  await expect(rows(page)).toHaveCount(3)
  const { box, more, save } = formOn(page)
  for (const [width, height] of [
    [960, 600],
    [375, 700],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const part of [page.locator('main'), page.locator('html'), ...(await rows(page).all())]) {
      expect(await overflow(part), `${width}`).toBe(0)
    }
    for (const row of (await rows(page).all()).slice(1)) {
      await expect(row.getByRole('button', { name: /更多操作/ })).toBeVisible()
    }
    await page
      .getByRole('button', { name: /更多操作/ })
      .first()
      .click()
    await page.getByRole('menuitem', { name: '改' }).click()
    for (let i = 0; i < 4; i++) await more.click()
    // 行再多，按钮也一直看得到。
    await expect(save).toBeInViewport({ ratio: 1 })
    expect(await overflow(box), `${width}`).toBe(0)
    await page.keyboard.press('Escape')
  }

  const nav = page.getByRole('navigation')
  await nav.hover()
  await page.mouse.wheel(300, 0)
  await expect.poll(() => nav.evaluate((one) => one.scrollLeft)).toBeGreaterThan(0)
  const last = nav.getByRole('link', { name: '升级' })
  await last.focus()
  await expect(last).toBeInViewport({ ratio: 1 })
  // 一行一个词，没有挤成竖着的。
  for (const link of await nav.getByRole('link').all()) expect((await link.boundingBox())!.height).toBeLessThan(36)
  await last.press('Enter')
  await expect(page.getByRole('heading', { name: '升级' })).toBeVisible()
  // 换了页面，现在这一项也要看得到。
  await expect(last).toBeInViewport({ ratio: 1 })
})
