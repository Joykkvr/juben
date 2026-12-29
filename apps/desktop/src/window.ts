import { fileURLToPath } from 'node:url'
import { BrowserWindow, dialog, nativeTheme, screen as displays, shell } from 'electron'
import type { Rectangle, WebContents } from 'electron'
import { LOCAL_PAGE, PRELOAD } from './files.ts'
import type { Screen } from './local/bridge.ts'
import { showContextMenu } from './menu.ts'
import { save, settings } from './settings.ts'

const DEFAULT_SIZE = { width: 1360, height: 860 }
const FORCE_CLOSE_MS = 3000
/** 自己取消的加载，比如正在打开时又换了别的页面。 */
const ABORTED = -3

export function isLocalUrl(url: string): boolean {
  return url.startsWith('file:') && fileURLToPath(url.replace(/[?#].*/, '')) === LOCAL_PAGE
}

/** 别的网址交给浏览器打开。其他协议可能会启动别的程序，一律不理。 */
function openOutside(url: string): void {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
}

/** 应用里只能打开自带页面和主机的页面。每个窗口都要过这一关，包括新开的图片窗口。 */
export function guard(contents: WebContents, isHostUrl: (url: string) => boolean): void {
  contents.on('will-navigate', (event) => {
    if (isHostUrl(event.url)) return
    event.preventDefault()
    openOutside(event.url)
  })
  contents.setWindowOpenHandler(({ url }) => {
    if (isHostUrl(url)) return { action: 'allow' }
    openOutside(url)
    return { action: 'deny' }
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('context-menu', (_event, params) => showContextMenu(contents, params))
}

/** 上次的位置还看得见才用，外接显示器可能已经拔掉了。 */
function placement(bounds: Rectangle | undefined): Partial<Rectangle> {
  if (!bounds) return DEFAULT_SIZE
  const { workArea } = displays.getDisplayMatching(bounds)
  const isVisible =
    bounds.x < workArea.x + workArea.width - 100 &&
    bounds.x + bounds.width > workArea.x + 100 &&
    bounds.y >= workArea.y - 10 &&
    bounds.y < workArea.y + workArea.height - 100
  return isVisible ? bounds : DEFAULT_SIZE
}

interface WindowEvents {
  onClosed(): void
  /** 主机的页面打不开。 */
  onLoadFailed(): void
  /** Windows 正在关机或注销。 */
  onSessionEnd(): void
}

export class MainWindow {
  private readonly events: WindowEvents
  private window: BrowserWindow | null = null
  private screen: Screen = { t: 'wait', text: '正在打开…' }
  /** 页面上有没存好的内容时怎么办：离开还是留下。 */
  private mayLeave = () => this.askToLeave()
  private onStayed: () => void = () => {}

  constructor(events: WindowEvents) {
    this.events = events
  }

  /** 正在显示自带页面，也就是还没有进到主机的页面里。 */
  get isLocal(): boolean {
    return this.window !== null && isLocalUrl(this.window.webContents.getURL())
  }

  get browserWindow(): BrowserWindow | null {
    return this.window
  }

  get currentScreen(): Screen {
    return this.screen
  }

  /** 打开窗口；已经开着就拿到最前面。返回是不是新开的，新开的要由调用的一方决定显示什么。 */
  open(): boolean {
    if (this.window) {
      if (this.window.isMinimized()) this.window.restore()
      this.window.show()
      this.window.focus()
      return false
    }
    const { bounds, isMaximized } = settings()
    const window = new BrowserWindow({
      ...placement(bounds),
      minWidth: 960,
      minHeight: 600,
      show: false,
      title: 'Plume',
      // 和页面的底色一样，打开时不会先闪一下白色。
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0b' : '#f2f2f3',
      webPreferences: { preload: PRELOAD, sandbox: true, contextIsolation: true, spellcheck: false },
    })
    this.window = window
    this.mayLeave = () => this.askToLeave()
    if (isMaximized) window.maximize()
    window.once('ready-to-show', () => window.show())
    window.on('close', () => save({ bounds: window.getNormalBounds(), isMaximized: window.isMaximized() }))
    window.on('closed', () => {
      this.window = null
      // 单独打开的图片窗口跟着一起关。
      for (const other of BrowserWindow.getAllWindows()) other.close()
      this.events.onClosed()
    })
    window.on('session-end', () => this.events.onSessionEnd())

    const { webContents } = window
    webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
      if (isMainFrame && code !== ABORTED) this.events.onLoadFailed()
    })
    webContents.on('will-prevent-unload', (event) => {
      // 在这里 preventDefault，意思是不理会页面的挽留。
      if (this.mayLeave()) event.preventDefault()
      else this.onStayed()
    })
    webContents.on('render-process-gone', (_event, { reason }) => {
      if (reason !== 'clean-exit') webContents.reload()
    })
    return true
  }

  /** 显示自带页面。 */
  show(screen: Screen): void {
    this.screen = screen
    if (!this.window) return
    if (this.isLocal) this.window.webContents.send('local:screen', screen)
    else void this.window.loadFile(LOCAL_PAGE).catch(() => {})
  }

  /** 打开主机的页面。打不开会触发 onLoadFailed。 */
  load(url: string): void {
    void this.window?.loadURL(url).catch(() => {})
  }

  /** 关上窗口。页面上有没存好的内容、用户又选了留下时返回 false。 */
  close({ force = false } = {}): Promise<boolean> {
    const { window } = this
    if (!window) return Promise.resolve(true)
    if (force) this.mayLeave = () => true
    return new Promise((done) => {
      // 页面卡住时关不掉，等一会儿就直接关。
      const destroying = force ? setTimeout(() => window.destroy(), FORCE_CLOSE_MS) : undefined
      window.once('closed', () => {
        clearTimeout(destroying)
        done(true)
      })
      this.onStayed = () => done(false)
      window.close()
    })
  }

  private askToLeave(): boolean {
    const choice = dialog.showMessageBoxSync(this.window!, {
      type: 'warning',
      message: '还有内容没有存到主机',
      detail: '现在离开，刚写的这部分会丢掉。',
      buttons: ['留下', '离开'],
      defaultId: 0,
      cancelId: 0,
    })
    return choice === 1
  }
}
