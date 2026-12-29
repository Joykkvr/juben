/** 测试时从这里启动。窗口照常打开和绘制，但是看不见、不抢焦点、点不到，不打扰正在用这台电脑的人。 */
import { join } from 'node:path'
import process from 'node:process'
import { app, BrowserWindow } from 'electron'

if (process.platform === 'darwin') app.setActivationPolicy('accessory')
app.on('browser-window-created', (_event, window) => {
  window.setOpacity(0)
  window.setIgnoreMouseEvents(true)
})
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive
BrowserWindow.prototype.focus = () => {}

await import(join(import.meta.dirname, '../dist/app/main.mjs'))
