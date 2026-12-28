import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    // 要启动真实主机，还要等它存盘。电脑忙的时候默认的 5 秒不够。
    testTimeout: 20_000,
  },
})
