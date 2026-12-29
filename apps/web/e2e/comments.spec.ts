import { api } from '@juben/contract'
import type { Locator, Page } from '@playwright/test'
import { caret, cell, dragShot, editorOf, openScript, openTogether, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const panelOf = (page: Page) => page.getByRole('complementary', { name: '评论' })
const threads = (page: Page) => panelOf(page).getByRole('article')
const composer = (page: Page) => panelOf(page).getByPlaceholder('写评论')

/** 像用鼠标拖过去一样，选中一段文字里的第 from 到第 to 个字。 */
async function select(target: Locator, from: number, to: number): Promise<void> {
  const spots = await target.evaluate(
    (element, range) => {
      element.scrollIntoView({ block: 'center' })
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!
      return range.map((offset) => {
        const spot = document.createRange()
        spot.setStart(text, offset)
        const { x, y, height } = spot.getBoundingClientRect()
        return [x, y + height / 2] as const
      })
    },
    [from, to],
  )
  const { mouse } = target.page()
  await mouse.move(...spots[0]!)
  await mouse.down()
  await mouse.move(...spots[1]!, { steps: 4 })
  await mouse.up()
}

async function comment(page: Page, target: Locator, from: number, to: number, body: string): Promise<void> {
  await select(target, from, to)
  await page.locator('[data-scroller]').getByRole('button', { name: '评论', exact: true }).click()
  await expect(composer(page)).toBeFocused()
  await page.keyboard.type(body)
  await panelOf(page).getByRole('button', { name: '评论', exact: true }).click()
  await expect(threads(page).filter({ hasText: body })).toBeVisible()
}

/** 点一条评论右边「…」里的一项。 */
async function choose(row: Locator, item: string): Promise<void> {
  await row.getByRole('button', { name: '这条评论的更多操作' }).click()
  await row.page().getByRole('menuitem', { name: item }).click()
}

test('选中文字写评论，另一个人马上看到；回复、改、标记已解决、重新打开、删除', async ({ host }) => {
  const [a, b] = await openTogether(host, small('柜门开了一条缝', '乙丙'))
  await comment(a, cell(a, 1), 0, 1, '这里太快了')
  await expect(threads(a).locator('blockquote')).toHaveText('柜')
  await expect(shotAt(b, 1).getByTitle('1 条评论')).toBeVisible()
  await b.getByRole('button', { name: '评论 1' }).click()
  await expect(panelOf(b)).toContainText('A · 第1格 · 第 1 镜')

  await threads(b).getByRole('button', { name: '回复' }).click()
  await b.keyboard.type('我加半秒')
  await b.keyboard.press('Shift+Enter')
  await b.keyboard.type('好了告诉你')
  await b.keyboard.press('ControlOrMeta+Enter')
  await expect(threads(a)).toContainText('我加半秒\n好了告诉你')

  // 别人的只能看，自己的能改；管理员能删任何人的。
  const mine = threads(b).locator('[data-comment]', { hasText: '我加半秒' })
  await expect(threads(b).getByRole('button', { name: '这条评论的更多操作' })).toHaveCount(1)
  await choose(mine, '修改')
  await b.keyboard.press('ControlOrMeta+A')
  await b.keyboard.type('加一秒')
  await b.getByRole('button', { name: '保存' }).click()
  await expect(threads(a)).toContainText('加一秒')
  await expect(threads(a)).not.toContainText('我加半秒')

  await threads(b).getByRole('button', { name: '标记已解决' }).click()
  await expect(shotAt(a, 1).getByTitle('写评论')).toBeAttached()
  await expect(threads(a)).toBeHidden()
  await panelOf(a).getByText('已解决 1 条').click()
  await expect(threads(a)).toContainText('小林')
  await expect(threads(a).getByRole('button', { name: '回复' })).toHaveCount(0)
  await threads(a).getByRole('button', { name: '重新打开' }).click()
  await expect(shotAt(b, 1).getByTitle('1 条评论')).toBeVisible()

  await choose(threads(a).locator('[data-comment]', { hasText: '这里太快了' }), '删除')
  await a.getByRole('button', { name: '删除' }).click()
  await expect(threads(b)).toContainText('这条评论已删除')
  await choose(threads(a).locator('[data-comment]', { hasText: '加一秒' }), '删除')
  await a.getByRole('button', { name: '删除' }).click()
  await expect(threads(b)).toHaveCount(0)
  await expect(panelOf(b)).toContainText('还没有评论')
})

test('三种视图都有条数，镜头移走评论跟着走，删掉那一镜后归到「原文已删除」', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙', '丁'), 'table')
  // 没有选中文字，直接点镜上的按钮。
  await shotAt(a, 1).hover()
  await shotAt(a, 1).getByTitle('写评论').click()
  await a.keyboard.type('给第一镜')
  await a.keyboard.press('ControlOrMeta+Enter')
  await a.locator('.segment').nth(1).hover()
  await a.locator('.segment').nth(1).getByTitle('写评论').click()
  await a.keyboard.type('给第二格')
  await a.keyboard.press('ControlOrMeta+Enter')
  await expect(threads(a)).toHaveCount(2)
  // 标题已经说明是哪一镜，不重复引用；原文改过以后，才显示当时写的是什么。
  await expect(panelOf(a).locator('blockquote')).toHaveCount(0)
  await caret(cell(b, 1))
  await b.keyboard.type('改过')
  await expect(panelOf(a).locator('blockquote')).toHaveText(['甲\n固定\n安静'])

  await dragShot(b, 1, 3)
  await expect(shotAt(a, 2).getByTitle('1 条评论')).toBeVisible()
  await expect(panelOf(a).getByRole('button', { name: 'A · 第1格 · 第 2 镜' })).toBeVisible()
  await b.getByRole('button', { name: '故事板' }).click()
  await expect(b.locator('[data-board] li').nth(1).getByTitle('1 条评论')).toBeVisible()
  await expect(b.locator('[data-board] h2').nth(1).getByTitle('1 条评论')).toBeVisible()
  await b.getByRole('button', { name: '剧本', exact: true }).click()
  await expect(shotAt(b, 2).getByTitle('1 条评论')).toBeVisible()

  await shotAt(b, 2).getByTitle('更多操作').click()
  await b.getByRole('menuitem', { name: '删除' }).click()
  const deleted = panelOf(a).getByRole('region', { name: '原文已删除' })
  await expect(deleted.getByRole('article')).toContainText('给第一镜')
  await expect(deleted.locator('blockquote')).toContainText('甲')
  await b.getByRole('button', { name: '撤销', exact: true }).first().click()
  await expect(deleted).toBeHidden()
  await expect(panelOf(a).getByRole('button', { name: 'A · 第1格 · 第 2 镜' })).toBeVisible()
})

test('说明文字、列表、表格里的字也能评论；点条数打开，点标题跳过去', async ({ host }) => {
  const { page } = await host.owner()
  const notes = `先看这一段说明\n\n- 列表里的一句\n\n| 名字 | 说明 |\n|---|---|\n| 红丝绒 | 一条线 |\n\n${small('甲'.repeat(8), '乙'.repeat(8))}`
  await openScript(page, await host.script(notes))
  await comment(page, editorOf(page).locator('> p').first(), 1, 4, '给说明')
  await comment(page, editorOf(page).locator('li p').first(), 0, 2, '给列表')
  await comment(page, editorOf(page).locator('td p').first(), 0, 3, '给表格')
  await expect(threads(page).locator('blockquote')).toHaveText(['看这一', '列表', '红丝绒'])
  for (const view of ['剧本', '分镜表']) {
    await page.getByRole('button', { name: view, exact: true }).click()
    for (const block of ['> p', 'li p', 'td p']) {
      await panelOf(page).getByRole('button', { name: '关闭' }).click()
      const target = editorOf(page).locator(block).and(page.locator('[data-comments="1"]')).first()
      const spot = await target.evaluate((element) => {
        element.scrollIntoView({ block: 'center' })
        const box = element.getBoundingClientRect()
        const mark = getComputedStyle(element, '::before')
        return {
          x: box.right - parseFloat(mark.right) - parseFloat(mark.width) / 2,
          y: box.top + parseFloat(mark.top) + parseFloat(mark.height) / 2,
        }
      })
      await page.mouse.click(spot.x, spot.y)
      await expect(threads(page)).toHaveCount(3)
    }
  }
  // 故事板里没有说明文字，跳回剧本。
  await page.getByRole('button', { name: '故事板' }).click()
  await page.setViewportSize({ width: 1360, height: 400 })
  await panelOf(page).getByRole('button', { name: '说明文字' }).last().click()
  await expect(editorOf(page).locator('td p').first()).toBeInViewport()
})

test('只读的人也能选中文字写评论', async ({ host }) => {
  const id = await host.script(small('甲乙丙丁戊己庚辛'))
  const { page } = await host.member('阿青', 'viewer')
  await page.goto(`/scripts/${id}`)
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await comment(page, cell(page, 1), 0, 1, '只读也能说')
  await shotAt(page, 3).hover()
  await shotAt(page, 3).getByTitle('写评论').click()
  await page.keyboard.type('再说一句')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(threads(page)).toHaveCount(2)
  await threads(page).first().getByRole('button', { name: '标记已解决' }).click()
  await expect(threads(page)).toHaveCount(1)
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'false')
})

test('已批准的剧本也能选中文字写评论', async ({ host }) => {
  const id = await host.script(small('甲乙丙丁戊己庚辛'))
  const { page, call } = await host.owner()
  await call(api.submitScript, { params: { id } })
  await call(api.approveScript, { params: { id } })
  await page.goto(`/scripts/${id}`)
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await comment(page, cell(page, 2), 0, 1, '批准以后才发现')
  await expect(threads(page).locator('blockquote')).toHaveText('乙')
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'false')
})

const ask = async (page: Page, no: number) => {
  await shotAt(page, no).hover()
  await shotAt(page, no).locator('.block-comments').click()
}

test('写到一半切走再回来，或者没发出去，字都还在', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.owner()
  await openScript(page, id)
  await ask(page, 1)
  await page.keyboard.type('写到一半')
  await ask(page, 2)
  await page.keyboard.type('另一镜')
  await panelOf(page).getByRole('button', { name: '关闭' }).click()
  await ask(page, 1)
  await expect(composer(page)).toHaveValue('写到一半')

  await host.stop()
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(page.getByText('连不上主机')).toBeVisible()
  await expect(composer(page)).toHaveValue('写到一半')
  await host.start()
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
  await composer(page).press('ControlOrMeta+Enter')
  await expect(threads(page)).toContainText('写到一半')
  await threads(page).getByRole('button', { name: '回复' }).click()
  await page.keyboard.type('回到一半')
  await page.keyboard.press('Escape')
  await threads(page).getByRole('button', { name: '回复' }).click()
  await expect(threads(page).getByPlaceholder('回复')).toHaveValue('回到一半')
  await ask(page, 2)
  await expect(composer(page)).toHaveValue('另一镜')
})

test('断线时别人写的评论，恢复后补上；正要评论的那一镜被删了，还能发出去', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const wire = await host.wire()
  const [{ page: a }, { page: b }] = [await host.owner(), await host.member('小林')]
  await Promise.all([openScript(a, id, 'script', wire.url), openScript(b, id)])
  await ask(a, 1)
  await a.keyboard.type('这一镜不要了吧')
  wire.cut()
  await ask(b, 2)
  await b.keyboard.type('断线时写的')
  await b.keyboard.press('ControlOrMeta+Enter')
  await expect(threads(b)).toHaveCount(1)
  await shotAt(b, 1).getByTitle('更多操作').click()
  await b.getByRole('menuitem', { name: '删除' }).click()
  wire.restore()
  await expect(threads(a)).toContainText('断线时写的', { timeout: 10_000 })
  const deleted = panelOf(a).getByRole('region', { name: '原文已删除' })
  await deleted.getByPlaceholder('写评论').press('ControlOrMeta+Enter')
  await expect(deleted.getByRole('article')).toContainText('这一镜不要了吧')
  await expect(deleted.locator('blockquote')).toContainText('甲')
})

test('评论不影响写字：别人评论正在打字的这一镜，光标和拼音都不动', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  const ime = await a.context().newCDPSession(a)
  await caret(cell(a, 1))
  await ime.send('Input.imeSetComposition', { text: 'hong', selectionStart: 4, selectionEnd: 4 })
  await shotAt(b, 1).hover()
  await shotAt(b, 1).getByTitle('写评论').click()
  await b.keyboard.type('在这儿')
  await b.keyboard.press('ControlOrMeta+Enter')
  await expect(shotAt(a, 1).getByTitle('1 条评论')).toBeVisible()
  await ime.send('Input.insertText', { text: '红' })
  await a.keyboard.type('丝')
  await expect.poll(() => textOf(cell(b, 1))).toBe('甲红丝')
})
