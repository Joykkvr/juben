/** 测试时从这里启动。窗口照常打开和绘制，但是看不见、不抢焦点、点不到，不打扰正在用这台电脑的人。 */
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow } from 'electron'

if (process.platform === 'darwin') app.setActivationPolicy('accessory')
app.on('browser-window-created', (_event, window) => {
  window.setOpacity(0)
  window.setIgnoreMouseEvents(true)
})
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive
BrowserWindow.prototype.focus = () => {}

// 主机会去 GitHub 看有没有新版，测试时不能真的连过去：按系统代理走的都交给假的代理，直接连的转给假的 GitHub。
const proxyRules = process.env.FAKE_PROXY ?? '127.0.0.1:9'
void app.whenReady().then(() => app.setProxy({ mode: 'fixed_servers', proxyRules }))
process.env.NODE_OPTIONS = `--import ${pathToFileURL(join(import.meta.dirname, 'divert.mjs'))}`

await import(join(import.meta.dirname, '../dist/app/main.mjs'))
