import { readFile } from 'node:fs/promises'
import { openScript, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture } from './samples.ts'

test('换视图停在同一镜，故事板点卡片回到分镜表', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(3)))
  await page.getByRole('navigation', { name: '格' }).getByRole('button', { name: /^D/ }).click()
  await page.getByRole('button', { name: '分镜表' }).click()
  const top = (selector: string) =>
    page.locator(selector).evaluateAll((all) => {
      const seen = all.find((one) => one.getBoundingClientRect().bottom > 150)!
      return seen.textContent.replace(/\s/g, '').slice(0, 30)
    })
  const inTable = await textOf(page.locator('.shot').nth(16).locator('p').first())
  expect(inTable.length).toBeGreaterThan(10)
  await page.getByRole('button', { name: '故事板' }).click()
  await expect(page.locator('[data-board] h2')).toHaveCount(6)
  expect(await top('[data-board] section')).toMatch(/^[CD]/)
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
