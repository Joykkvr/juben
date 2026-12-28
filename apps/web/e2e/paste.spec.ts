import { caret, editorOf, openScript } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('粘贴带镜头标记的文字，先问怎么处理', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script('开头'))
  const paste = async () => {
    await caret(editorOf(page).locator('p', { hasText: '开头' }))
    await page.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      const target = document.querySelector('.script-editor')!
      target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, small('甲乙'))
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
