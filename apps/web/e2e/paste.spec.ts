import { api } from '@juben/contract'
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
  await expect(editorOf(page)).toBeFocused()
  await page.waitForTimeout(50)
  await page.keyboard.type('接着写')
  await expect(editorOf(page)).toContainText('1（3s）')
  await expect(editorOf(page).locator('p').last()).toHaveText('音效：安静接着写')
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

test('正在问怎么粘贴时不能编辑了，先等着，能编辑了再粘贴', async ({ host }) => {
  const id = await host.script('开头')
  const { page } = await host.member('小林')
  const { call } = await host.owner()
  await openScript(page, id)
  await caret(editorOf(page).locator('p', { hasText: '开头' }))
  await pasteText(page, small('甲乙'))
  const lin = (await call(api.members)).find(({ name }) => name === '小林')!
  const become = (role: 'viewer' | 'editor') => call(api.updateMember, { params: { id: lin.id }, body: { role } })
  const paste = page.getByRole('button', { name: '按镜头导入' })
  await become('viewer')
  await expect(paste).toBeDisabled()
  await expect(page.getByRole('dialog')).toContainText('现在不能编辑')
  await become('editor')
  await paste.click()
  await expect(page.locator('.shot')).toHaveCount(2)
})
