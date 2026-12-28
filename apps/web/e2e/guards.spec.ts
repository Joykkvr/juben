import type { Page } from '@playwright/test'
import { caret, cell, editorOf, openTogether, same, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

const paragraph = (page: Page, text: string) => editorOf(page).locator('p', { hasText: text }).first()
const blocked = (page: Page) => page.getByText('小林正在写，先别动这里')
const press = async (page: Page, key: string, times: number) => {
  for (let i = 0; i < times; i += 1) await page.keyboard.press(key)
}

/** 对方正在写的时候做一件事，做完对方还在接着写。 */
async function whileTyping(b: Page, text: string, act: () => Promise<void>) {
  const typing = b.keyboard.type(text, { delay: 30 })
  await act()
  await typing
}

test('别人正在写的一段，不能变成列表、引用、标题', async ({ host }) => {
  const [a, b] = await openTogether(host, '第一段。\n\n第二段。\n\n第三段。\n\n第四段。')
  for (const [text, keys] of [
    ['第一段。', '- '],
    ['第二段。', '1. '],
    ['第三段。', '> '],
    ['第四段。', '# '],
  ] as const) {
    await caret(paragraph(b, text))
    await b.keyboard.type('甲')
    await expect(paragraph(a, text)).toHaveAttribute('data-writer', '小林正在写')
    await caret(paragraph(a, text), 'start')
    await whileTyping(b, '乙丙丁戊己庚辛', () => a.keyboard.type(keys))
    await expect(blocked(a)).toBeVisible()
    // 符号当普通文字留着。
    await expect.poll(() => textOf(paragraph(a, text))).toBe(`${keys}${text}甲乙丙丁戊己庚辛`)
  }
  await expect(editorOf(a).locator('ul, ol, blockquote, h1')).toHaveCount(0)
  await same(a, b)
})

test('别人正在写的一段，不能从中间拆开，可以在后面另起一段', async ({ host }) => {
  const [a, b] = await openTogether(host, `前半句，后半句。\n\n${small('甲乙')}`)
  const visuals = (page: Page) => shotAt(page, 1).locator('p[data-kind=visual]')
  for (const [place, before] of [
    [(page: Page) => editorOf(page).locator('p').first(), '前半句，后半句。'],
    [(page: Page) => cell(page, 1), '甲'],
  ] as const) {
    await caret(place(b))
    await b.keyboard.type('一二三')
    await expect.poll(() => textOf(place(a))).toBe(`${before}一二三`)
    await caret(place(a), 'start')
    await press(a, 'ArrowRight', before.length)
    await whileTyping(b, '四五六七八九十', () => a.keyboard.press('Enter'))
    await expect(blocked(a)).toBeVisible()
    await expect.poll(() => textOf(place(a))).toBe(`${before}一二三四五六七八九十`)

    await caret(place(a))
    await whileTyping(b, '。写完了', () => a.keyboard.press('Enter'))
  }
  await expect(visuals(a)).toHaveCount(2)
  expect(await textOf(visuals(a).first())).toBe('甲一二三四五六七八九十。写完了')
  expect(await textOf(editorOf(a).locator('p').first())).toBe('前半句，后半句。一二三四五六七八九十。写完了')
  await same(a, b)
})

test('别人正在写的一段，中间不能加换行，也不能去掉换行；可以在最后加', async ({ host }) => {
  const [a, b] = await openTogether(host, '第一行，写到这里。\n第二行。')
  const line = (page: Page) => editorOf(page).locator('p').first()
  await caret(line(b))
  await b.keyboard.type('一二三')
  await expect.poll(() => textOf(line(a))).toBe('第一行，写到这里。第二行。一二三')
  // 光标依次停在：第二行「一二三」前面、第二行开头、第一行中间。
  await caret(line(a), 'start')
  await press(a, 'ArrowRight', '第一行，写到这里。'.length + 1 + '第二行。'.length)
  await whileTyping(b, '四五六', () => a.keyboard.press('Shift+Enter'))
  await expect(blocked(a)).toBeVisible()
  await press(a, 'ArrowLeft', '第二行。'.length)
  await whileTyping(b, '七八九', () => a.keyboard.press('Backspace'))
  await press(a, 'ArrowLeft', 1 + '写到这里。'.length)
  await whileTyping(b, '十百千', () => a.keyboard.press('Shift+Enter'))
  await expect(line(a).locator('br:not([class])')).toHaveCount(1)

  await caret(line(a))
  await whileTyping(b, '。写完了', async () => {
    await a.keyboard.press('Shift+Enter')
    await a.keyboard.type('第三行')
  })
  await expect(line(a).locator('br:not([class])')).toHaveCount(2)
  await expect.poll(() => textOf(line(a))).toBe('第一行，写到这里。第二行。一二三四五六七八九十百千。写完了第三行')
  await same(a, b)
})

test('镜里别人光标所在的那一段，不能并到别的段里去；另一段可以', async ({ host }) => {
  const [a, b] = await openTogether(host, '## A · 室内\n\n**1（3s）**\n第一行\n第二行\n镜头：固定')
  const lines = (page: Page) => shotAt(page, 1).locator('p[data-kind=visual]')
  await caret(lines(b).nth(1))
  await b.keyboard.type('甲')
  await expect.poll(() => textOf(lines(a).nth(1))).toBe('第二行甲')
  await caret(lines(a).nth(1), 'start')
  await whileTyping(b, '乙丙丁戊己', () => a.keyboard.press('Backspace'))
  await expect(blocked(a)).toBeVisible()
  await expect.poll(() => textOf(lines(a).nth(1))).toBe('第二行甲乙丙丁戊己')

  // 对方换到第一行写，第二行就能并上去了。
  await caret(lines(b).first(), 'start')
  await b.keyboard.type('先')
  await expect.poll(() => textOf(lines(a).first())).toBe('先第一行')
  await caret(lines(a).nth(1), 'start')
  await a.keyboard.press('Backspace')
  await expect(lines(a)).toHaveCount(1)
  await b.keyboard.type('写')
  await expect.poll(() => textOf(lines(a).first())).toBe('先写第一行第二行甲乙丙丁戊己')
  await same(a, b)
})

test('列表里别人正在写的一项：前后能加新的，不能把列表从中间断开', async ({ host }) => {
  const [a, b] = await openTogether(host, '- 第一项\n- 第二项\n- 第三项')
  const items = (page: Page) => editorOf(page).locator('li p')
  await caret(items(b).nth(2))
  await b.keyboard.type('甲')
  await expect.poll(() => textOf(items(a).nth(2))).toBe('第三项甲')
  // 在第一项后面加一项，别人那一项往下挪一位，照常写。
  await caret(items(a).nth(0))
  await whileTyping(b, '乙丙丁', () => a.keyboard.press('Enter'))
  await expect(items(a)).toHaveCount(4)
  await expect.poll(() => textOf(items(a).nth(3))).toBe('第三项甲乙丙丁')
  // 空的一项上再回车，会把列表断成两截。
  await whileTyping(b, '戊己庚', () => a.keyboard.press('Enter'))
  await expect(blocked(a)).toBeVisible()
  await expect(editorOf(a).locator('ul')).toHaveCount(1)
  await expect.poll(() => textOf(items(b).nth(3))).toBe('第三项甲乙丙丁戊己庚')
  await same(a, b)
})
