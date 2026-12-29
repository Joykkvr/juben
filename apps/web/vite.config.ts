import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string
}
// 出安装包时可以指定版本，见 apps/desktop/scripts/bundle.ts。
const appVersion = process.env.APP_VERSION ?? version
const host = 'http://127.0.0.1:5190'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // 页面在内网打开，下载一次就一直用缓存，不用拆成几个文件。
  build: { target: 'chrome130', chunkSizeWarningLimit: 2000 },
  server: {
    port: 5193,
    strictPort: true,
    // 开发时页面由 Vite 提供，接口和协作转给主机。Host 保持不变，主机才能核对来源。
    proxy: { '/api': { target: host }, '/health': { target: host }, '/collab': { target: host, ws: true } },
  },
})
