import type { Page } from '@playwright/test'
import { openScript, shotAt } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

/** 在页面里现画一张图，省得往仓库里放图片。 */
const picture = async (page: Page, name: string, color: string, type = 'image/png') => {
  const base64 = await page.evaluate(
    ([fill, mime]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
      const context = canvas.getContext('2d')!
      context.fillStyle = fill!
      context.fillRect(0, 0, 900, 600)
      return canvas.toDataURL(mime).split(',')[1]!
    },
    [color, type],
  )
  return { name, mimeType: type, buffer: Buffer.from(base64, 'base64') }
}

test('加参考图、换顺序、删掉；故事板用第一张当封面', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  const button = shotAt(page, 1).locator('.shot-images')
  await button.click()
  await page
    .getByLabel('选参考图')
    .setInputFiles([await picture(page, '红.png', '#c00'), await picture(page, '蓝.webp', '#00c', 'image/webp')])
  const thumbnails = page.getByRole('dialog').getByRole('img')
  await expect(thumbnails).toHaveCount(2)
  const order = () => thumbnails.evaluateAll((all) => all.map((one) => (one as HTMLImageElement).src))
  const [red, blue] = await order()

  await thumbnails.nth(1).dragTo(thumbnails.nth(0))
  await expect.poll(order).toEqual([blue, red])
  await page.getByRole('button', { name: '删掉参考图 2' }).click()
  await expect(thumbnails).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(button).toHaveText('1')

  await page.getByRole('button', { name: '故事板' }).click()
  const cover = page.locator('[data-board] img')
  await expect(cover).toHaveCount(1)
  expect(await cover.evaluate((one: HTMLImageElement) => [one.src, one.naturalWidth])).toEqual([blue, 480])
})

test('不是图片或已经损坏时说明原因，不留半成品', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')), 'table')
  await shotAt(page, 1).locator('.shot-images').click()
  const picker = page.getByLabel('选参考图')
  await picker.setInputFiles({ name: '说明.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
  await expect(page.getByText('参考图只支持 PNG、JPEG、WebP')).toBeVisible()
  await picker.setInputFiles({ name: '坏的.png', mimeType: 'image/png', buffer: Buffer.from('不是图片') })
  await expect(page.getByText('「坏的.png」打不开')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('img')).toHaveCount(0)
})

test('拖一张图片到某一镜上，就放进那一镜', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  const { buffer } = await picture(page, '绿.png', '#0a0')
  const box = (await shotAt(page, 2).locator('p').first().boundingBox())!
  await page.evaluate(
    ([base64, x, y]) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], '绿.png', { type: 'image/png' }))
      const at = { clientX: x, clientY: y }
      document
        .elementFromPoint(at.clientX, at.clientY)!
        .dispatchEvent(new DragEvent('drop', { ...at, dataTransfer: data, bubbles: true, cancelable: true }))
    },
    [buffer.toString('base64'), box.x + 5, box.y + 5] as const,
  )
  await expect(shotAt(page, 2).locator('.shot-images')).toHaveText('1')
  await expect(shotAt(page, 1).locator('.shot-images')).toHaveText('')
})
