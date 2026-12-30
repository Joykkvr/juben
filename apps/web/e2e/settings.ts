import type { Page } from '@playwright/test'

/** 点齿轮，再点左边的那一页。 */
export async function openSettings(page: Page, name: '主机' | 'AI 写作' | '版本') {
  await page.getByRole('banner').getByRole('link', { name: '设置' }).click()
  await page.getByRole('navigation', { name: '设置' }).getByRole('link', { name }).click()
}
