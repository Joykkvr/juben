import { defineConfig } from '@playwright/test'

/** 开真的 Electron 来测外壳。要先运行 scripts/bundle.ts。 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
})
