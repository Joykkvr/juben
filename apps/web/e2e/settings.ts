import type { Page } from '@playwright/test'

type Place = '供应商' | '智能路由' | '写作要求' | '用量' | '主机' | 'Agent 连接' | '插件' | '设置'

/** 点齿轮，再点左边的那一页。 */
export async function openSettings(page: Page, name: Place) {
  await page.getByRole('banner').getByRole('link', { name: '设置' }).click()
  await page.getByRole('navigation', { name: '设置' }).getByRole('link', { name, exact: true }).click()
}

/** 「设置」页上的一行，按左边的名字找。 */
export const rowOn = (page: Page, name: string) => page.getByRole('main').getByRole('group', { name, exact: true })
