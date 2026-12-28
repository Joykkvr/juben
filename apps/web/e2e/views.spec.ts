import { readFile } from 'node:fs/promises'
import { openScript, shotAt } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture } from './samples.ts'

test('换视图停在同一镜，故事板点卡片回到分镜表', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(3)))
  /** 最上面露出来的那一格的标题。 */
  const top = (titles: string, under: string) =>
    page.locator(titles).evaluateAll((all, area) => {
      const line = document.querySelector(area)!.getBoundingClientRect().bottom
      return all.findLast((one) => one.getBoundingClientRect().top < line + 40)!.textContent
    }, under)
  const tab = page.getByRole('navigation', { name: '格' }).getByRole('button', { name: /^D/ })
  const title = (await tab.textContent())!
  await tab.click()
  await expect.poll(() => top('.segment-title', 'nav[aria-label=格]')).toBe(title)
  await page.getByRole('button', { name: '分镜表' }).click()
  await expect.poll(() => top('.segment-title', '.sticky')).toBe(title)
  await page.getByRole('button', { name: '故事板' }).click()
  await expect(page.locator('[data-board] h2')).toHaveCount(6)
  await expect.poll(() => top('[data-board] h2 > span:first-child', 'nav[aria-label=格]')).toBe(title)
  const card = page.locator('[data-board] button[data-id]').last()
  const id = await card.getAttribute('data-id')
  await card.click()
  await expect(page).toHaveURL(/view=table/)
  expect(id).toHaveLength(16)
  await expect(shotAt(page, 34)).toBeInViewport()
})

test('导出 Markdown 和 Excel，复制一格', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(1), '样本/一'), 'table')
  const save = async (item: string) => {
    await page.getByRole('button', { name: '导出' }).click()
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: item }).click(),
    ])
    return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
  }
  const markdown = await save('导出 Markdown')
  expect(markdown.name).toBe('样本 一.md')
  expect(markdown.bytes.toString().match(/^\*\*\d+（/gm)).toHaveLength(31)
  const excel = await save('导出分镜表 Excel')
  expect([excel.name, excel.bytes.subarray(0, 2).toString()]).toEqual(['样本 一.xlsx', 'PK'])

  await page.locator('.segment').first().getByTitle('更多操作').click()
  await page.getByRole('menuitem', { name: '复制这一格的 Markdown' }).click()
  await expect(page.getByText('已复制')).toBeVisible()
})
