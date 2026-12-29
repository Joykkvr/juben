import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { protocol } from 'electron'
import { LOCAL_FILES } from '../files.ts'

/** 自带页面用自己的协议打开。file:// 的页面能去读这台电脑上的其他文件，所以打包时把它关了。 */
export const LOCAL_URL = 'plume://local/index.html'
export const isLocalUrl = (url: string): boolean => url.replace(/[?#].*/, '') === LOCAL_URL

const TYPES: Record<string, string> = {
  'index.html': 'text/html; charset=utf-8',
  'page.js': 'text/javascript; charset=utf-8',
  'local.css': 'text/css',
  'tokens.css': 'text/css',
  'icon.svg': 'image/svg+xml',
}

/** 要赶在 Electron 准备好之前登记。 */
export const registerLocalPages = (): void =>
  protocol.registerSchemesAsPrivileged([{ scheme: 'plume', privileges: { standard: true, secure: true } }])

export function serveLocalPages(): void {
  protocol.handle('plume', ({ url }) => {
    const name = new URL(url).pathname.slice(1)
    const type = TYPES[name]
    if (!type) return new Response(null, { status: 404 })
    return new Response(readFileSync(join(LOCAL_FILES, name)), { headers: { 'content-type': type } })
  })
}
