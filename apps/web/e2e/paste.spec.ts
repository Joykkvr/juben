import { caret, cell, editorOf, openScript, pasteText } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('粘贴带镜头标记的文字，先问怎么处理', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script('开头'))
  const paste = async () => {
    await caret(editorOf(page).locator('p', { hasText: '开头' }))
    await pasteText(page, small('甲乙'))
  }
  await paste()
  await page.getByRole('button', { name: '按普通文字粘贴' }).click()
  await expect(editorOf(page)).toContainText('1（3s）')
  await expect(page.locator('.shot')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()

  await paste()
  await page.getByRole('button', { name: '按镜头导入' }).click()
  await expect(page.locator('.shot')).toHaveCount(2)
  await expect(page.locator('.segment-title')).toHaveText('A · 第1格')
  await expect(editorOf(page)).toContainText('开头')
})

test('往镜和格标题里粘贴带 Markdown 符号的文字，照原样留着', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')))
  for (const [place, text] of [
    [cell(page, 1), '甲'],
    [page.locator('.segment-title'), 'A · 第1格'],
  ] as const) {
    await caret(place)
    await pasteText(page, '`乙`~~丙~~')
    await expect(place).toHaveText(`${text}\`乙\`~~丙~~`)
  }
})
