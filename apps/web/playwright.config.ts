import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    // 本机直接用装好的 Chrome，不用另外下载浏览器；GitHub 上用 Playwright 自带的。
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    viewport: { width: 1360, height: 820 },
    locale: 'zh-CN',
    trace: 'retain-on-failure',
  },
})
