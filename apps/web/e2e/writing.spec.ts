import { caret, cell, editorOf, openScript, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('普通段落切成镜头，从中间再切成两镜', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script('第一段。\n\n第二段。\n\n第三段前半，后半。'))
  await caret(editorOf(page).locator('p', { hasText: '第一段' }), 'start')
  // 选中前两段：从第一段开头到第二段「段」字前面。
  await page.keyboard.press('Shift+ArrowDown')
  for (let i = 0; i < 2; i += 1) await page.keyboard.press('Shift+ArrowRight')
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect(page.locator('.shot')).toHaveCount(2)
  expect(await visuals(page)).toEqual(['第一段。', '第二段。'])

  await caret(editorOf(page).locator('p', { hasText: '第三段' }))
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect(page.locator('.shot')).toHaveCount(3)
  await caret(cell(page, 3))
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowLeft')
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect.poll(() => visuals(page)).toEqual(['第一段。', '第二段。', '第三段前半，', '后半。'])
})

test('回车分段，空段再回车新建一镜；退格合并', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')))
  await caret(cell(page, 1))
  await page.keyboard.press('Enter')
  await page.keyboard.type('第二段')
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveText(['甲', '第二段'])

  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新的一镜')
  await expect(page.locator('.shot')).toHaveCount(2)
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveCount(2)
  expect(await textOf(cell(page, 2))).toBe('新的一镜')
  await expect(shotAt(page, 2)).toHaveAttribute('data-no', '2')

  await caret(shotAt(page, 1).locator('p[data-kind=visual]').nth(1), 'start')
  await page.keyboard.press('Backspace')
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveText(['甲第二段'])
})

test('直接打标记也能建镜、改类型', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(''))
  await editorOf(page).locator('p').first().click()
  await page.keyboard.type('1（2.5s）')
  await page.keyboard.type('门打开。')
  await page.keyboard.press('Enter')
  await page.keyboard.type('对白：走吧')
  // 列名太长的，写其中一个词也认。
  await page.keyboard.press('Enter')
  await page.keyboard.type('光影：清晨侧光')
  await page.keyboard.press('Enter')
  await page.keyboard.type('镜头角度：俯拍')
  await expect(page.locator('.shot')).toHaveCount(1)
  await expect(page.getByLabel('时长，秒')).toHaveValue('2.5')
  expect(await textOf(cell(page, 1))).toBe('门打开。')
  expect(await textOf(cell(page, 1, 'dialogue'))).toBe('走吧')
  expect(await textOf(cell(page, 1, 'look'))).toBe('清晨侧光')
  expect(await textOf(cell(page, 1, 'angle'))).toBe('俯拍')
  const label = (kind: string) => cell(page, 1, kind).evaluate((line) => getComputedStyle(line, '::before').content)
  expect(await Promise.all(['look', 'angle'].map(label))).toEqual(['"光影/滤镜/风格"', '"镜头角度"'])
})

test('一整段、一个词地删，也不会把两类文字并到一起', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')))
  const lines = () =>
    shotAt(page, 1)
      .locator('p')
      .evaluateAll((all) => all.map((one) => one.textContent))
  const isMac = await page.evaluate(() => navigator.platform.startsWith('Mac'))
  const back = [
    'Backspace',
    'Shift+Backspace',
    'ControlOrMeta+Backspace',
    ...(isMac ? ['Alt+Backspace', 'Control+h'] : []),
  ]
  const forward = [
    'Delete',
    'ControlOrMeta+Delete',
    ...(isMac ? ['Alt+Delete', 'Control+d', 'Alt+d', 'Control+Alt+Backspace', 'Control+k'] : []),
  ]
  await page.getByRole('button', { name: '分镜表' }).click()
  for (const key of back) {
    await caret(cell(page, 1, 'camera'), 'start')
    await page.keyboard.press(key)
    expect(await lines(), key).toEqual(['甲', '固定', '安静'])
  }
  for (const key of forward) {
    await caret(cell(page, 1))
    await page.keyboard.press(key)
    expect(await lines(), key).toEqual(['甲', '固定', '安静'])
  }
  // 不在开头和末尾时，照常删掉一整段。
  await caret(cell(page, 1, 'camera'))
  await page.keyboard.press('ControlOrMeta+Backspace')
  expect(await lines()).toEqual(['甲', '', '安静'])
  // 剧本视图里和单按退格一样，先变成上一段的类型，不直接并过去。
  await page.getByRole('button', { name: '剧本', exact: true }).click()
  await caret(cell(page, 1, 'sound'), 'start')
  await page.keyboard.press('ControlOrMeta+Backspace')
  expect(await lines()).toEqual(['甲', '', '安静'])
  await expect(shotAt(page, 1).locator('p[data-kind=camera]')).toHaveText(['', '安静'])
})

test('镜和格标题里打 Markdown 符号，照原样留着；粗体斜体在镜里能用', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(`说明\n\n${small('甲')}`))
  const shot = shotAt(page, 1)
  const title = page.locator('.segment-title')
  const typed = async (place: ReturnType<typeof cell>, text: string, edge: 'start' | 'end' = 'end') => {
    await caret(place, edge)
    await page.keyboard.type(text)
  }
  await typed(cell(page, 1), '`乙`~~丙~~')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('---')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('*** ')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('# - > 1. ')
  await expect(shot.locator('p[data-kind=visual]')).toHaveText(['甲`乙`~~丙~~', '---', '***', '# - > 1.'])
  await typed(cell(page, 1, 'sound'), '**很** _静_', 'start')
  await expect(cell(page, 1, 'sound').locator('strong')).toHaveText('很')
  await expect(cell(page, 1, 'sound').locator('em')).toHaveText('静')
  await typed(title, '`乙`~~丙~~**丁**')
  await typed(title, '- ', 'start')
  // 标题只有一行，在中间按 Shift + 回车也不会切断它。
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('.shot')).toHaveCount(2)
  await expect(title).toHaveText(['- A · 第1格`乙`~~丙~~**丁**'])
  // 普通段落里还是照旧。
  await typed(editorOf(page).locator('p', { hasText: '说明' }), '`码`')
  await expect(editorOf(page).locator('code')).toHaveText('码')
})

test('标题、列表这些快捷键不会改掉镜里文字的类型，也不会把格变成别的', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(`说明\n\n${small('甲')}`))
  const shape = () =>
    editorOf(page).evaluate((root) =>
      [...root.querySelectorAll('h1, h2, h3, h4, li, blockquote, pre, .segment-title, p')].map(
        (one) =>
          `${one.getAttribute('data-kind') ?? one.className.replace(/ .*/, '') ?? ''}${one.tagName}:${one.textContent}`,
      ),
    )
  const before = await shape()
  const keys = [
    ...['0', '1', '2', '3', '4', 'c'].map((key) => `ControlOrMeta+Alt+${key}`),
    ...['7', '8', '9', 'b', 's'].map((key) => `ControlOrMeta+Shift+${key}`),
    'ControlOrMeta+e',
  ]
  for (const place of [cell(page, 1, 'camera'), page.locator('.segment-title')]) {
    for (const key of keys) {
      await caret(place)
      await page.keyboard.press(key)
      expect(await shape(), key).toEqual(before)
    }
  }
  // 从镜前面的说明一直选到镜里，也不改。
  await caret(editorOf(page).locator('p', { hasText: '说明' }), 'start')
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('ControlOrMeta+Shift+8')
  expect(await shape()).toEqual(before)
  // 普通段落里照常变成标题。
  await caret(editorOf(page).locator('p', { hasText: '说明' }))
  await page.keyboard.press('ControlOrMeta+Alt+2')
  await expect(editorOf(page).locator('h2')).toHaveText('说明')
})
