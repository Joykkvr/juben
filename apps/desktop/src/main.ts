import { createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { findInvite, LOGIN_COOKIE, targetOf, UPGRADE_PACKAGE_PATH } from '@juben/shell'
import type { ShellBridge } from '@juben/shell'
import { findBackups, NEARBY_BACKUPS, restoreBackup } from '@juben/shell/backup'
import { app, dialog, ipcMain, Menu, powerMonitor, powerSaveBlocker, session, shell } from 'electron'
import type { IpcMainInvokeEvent, MessageBoxOptions, Tray, WebContents } from 'electron'
import { Host } from './host.ts'
import type { BackupPlace, RestoreChoice } from './local/bridge.ts'
import { isLocalUrl, registerLocalPages, serveLocalPages } from './local/protocol.ts'
import { log, logFile, openLog } from './log.ts'
import { applicationMenu, createTray } from './menu.ts'
import {
  BACKUP_FOLDER,
  backupPlaceIn,
  freePlace,
  makeWritable,
  placeIn,
  problemWith,
  problemWithBackup,
} from './place.ts'
import { askHostId, findAddress } from './remote.ts'
import { save, settings } from './settings.ts'
import { isInPlace } from './upgrade/mac.ts'
import { cleanUpgrade, prepareUpgrade } from './upgrade/prepare.ts'
import { guard, MainWindow } from './window.ts'

const isMac = process.platform === 'darwin'
/** 连不上主机时，隔这么久再试一次。 */
const RETRY_MS = 5000
/** 安装程序要等应用退完才能换文件，最多等这么久。 */
const QUIT_TIMEOUT_MS = 60_000

// 测试时把设置放到别处，不碰这台电脑上真正在用的。开发时也和装好的应用分开。
const shellDir = process.env.PLUME_SHELL_DIR ?? (app.isPackaged ? null : join(app.getPath('appData'), 'Plume 开发'))
if (shellDir) {
  mkdirSync(shellDir, { recursive: true })
  app.setPath('userData', shellDir)
}
/** 没有选过时，剧本放在这里。设置放到别处时也跟着走，不然测试和开发会找到这台电脑上真的剧本和备份。 */
const DEFAULT_DATA_DIR = join(shellDir ?? homedir(), 'plume')
app.setAppUserModelId('app.plume.desktop')
registerLocalPages()

const host = new Host({
  onReady() {
    if (failedUpgrade) host.send({ t: 'install-failed', message: failedUpgrade })
    failedUpgrade = null
    // 重新启动时窗口里已经是主机的页面了，它自己会重新连上。
    if (window.isLocal) present()
  },
  onFailed() {
    if (window.isLocal) present()
    else void askAboutFailure()
  },
  onInstall: (file) => void upgradeHost(file),
})

const window = new MainWindow({
  onClosed() {
    if (isLeaving || isUpgrading) return
    if (settings().use?.as !== 'host') void quit()
    else if (!settings().knowsBackground) {
      save({ knowsBackground: true })
      const where = isMac ? '屏幕上方菜单栏里的 P 图标' : '任务栏右下角的 P 图标'
      void tell({ message: 'Plume 还在后台运行', detail: `其他人可以继续写。要退出，请点${where}，选「退出」。` })
    }
  },
  // 主机正在重新启动时刷新页面就会这样，等一下再看该显示什么。
  onLoadFailed: () => void wait(1000).then(present),
  onSessionEnd: () => host.send({ t: 'stop' }),
})

let tray: Tray | null = null
let awake: number | null = null
let isLeaving = false
let isUpgrading = false
/** 上次没有换成新版的原因。主机重新启动好以后告诉它，让页面上能看到。 */
let failedUpgrade: string | null = null
let retrying: NodeJS.Timeout | undefined

/** 给用户看的原因。我们自己写的都是中文；系统给的是英文，换成大概的意思，原文写进日志。 */
function explain(error: unknown): string {
  const { code, message, stack } = error as NodeJS.ErrnoException
  log(stack ?? String(error))
  if (code === 'ENOSPC') return '硬盘空间不够，请清理以后再试。'
  if (code === 'EACCES' || code === 'EPERM') return '这个账号没有权限做这一步。'
  return /[一-龥]/.test(message) ? message : '出了意外的错，具体原因在日志里。'
}
const ask = (options: MessageBoxOptions) => {
  const parent = window.browserWindow
  return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)
}
const tell = (options: MessageBoxOptions) => ask({ type: 'info', buttons: ['知道了'], ...options })

/** 把做到哪里告诉页面，变化不到百分之一就不说。 */
function reportTo(page: WebContents): (done: number) => void {
  let shown = 0
  return (done) => {
    if ((done - shown < 0.01 && done < 1) || page.isDestroyed()) return
    shown = done
    page.send('progress', done)
  }
}

/** 主机的地址。这台电脑自己当主机时走本机，不受网络变化影响。 */
function hostUrl(): string | null {
  const { use, port } = settings()
  if (!use) return null
  return use.as === 'host' ? `http://127.0.0.1:${port}` : use.url
}
const isHostUrl = (url: string) => URL.canParse(url) && new URL(url).origin === hostUrl()

// 窗口

function open(): void {
  if (window.open()) present()
}

/** 按这台电脑的用途和主机的状态，决定窗口里显示什么。 */
function present(): void {
  clearTimeout(retrying)
  const { use } = settings()
  if (!use) window.show({ t: 'choose', place: placeIn(DEFAULT_DATA_DIR) })
  else if (use.as === 'member') void connect(use)
  else if (host.address) window.load(`${hostUrl()}/owner#${host.address.ownerKey}`)
  else if (host.failure) window.show({ t: 'failed', ...host.failure })
  else window.show({ t: 'wait', text: '正在启动主机…' })
}

async function connect({ url, hostId }: { url: string; hostId: string }): Promise<void> {
  window.show(window.currentScreen.t === 'unreachable' ? window.currentScreen : { t: 'wait', text: '正在连接主机…' })
  const reason = await askHostId(url).then(
    (found) => (found === hostId ? null : '这个地址上现在是另一台主机。'),
    explain,
  )
  // 等的时候可能已经换了地址，或者重新选了用途。
  if (hostUrl() !== url) return
  if (reason === null) return window.load(url)
  window.show({ t: 'unreachable', url, reason })
  retrying = setTimeout(present, RETRY_MS)
}

// 当主机

function startHosting(): void {
  const { use, port, backupTo } = settings()
  if (use?.as !== 'host') return
  host.start({ dataDir: use.dataDir, port, backupTo: backupTo?.[use.dataDir] })
  // 覆盖更新或者换过位置以后，系统不一定还认原来登记的，所以每次都核对。
  if (settings().opensAtLogin !== false && !isOpenAtLogin()) setOpenAtLogin(true)
  awake ??= powerSaveBlocker.start('prevent-app-suspension')
  tray ??= createTray({ open, quit: () => void askToQuit(), isOpenAtLogin, setOpenAtLogin })
}

async function stopHosting(): Promise<void> {
  await host.stop()
  if (awake !== null) powerSaveBlocker.stop(awake)
  awake = null
  tray?.destroy()
  tray = null
}

/** 窗口没开着，或者里面是主机的页面、可能还有没存好的内容时，不换掉窗口，另外弹出来问。 */
async function askAboutFailure(): Promise<void> {
  const { reason, isDamaged } = host.failure!
  const { response } = await ask({
    type: 'error',
    message: '主机停下了，其他人现在连不上',
    detail: reason,
    buttons: [isDamaged ? '从备份恢复' : '重新启动', '打开日志', '以后再说'],
    cancelId: 2,
  })
  if (response === 0 && !isDamaged) startHosting()
  if (response === 0 && isDamaged) {
    window.open()
    present()
  }
  if (response === 1) await shell.openPath(logFile())
}

const LOGIN_ITEM = { args: ['--hidden'] }
const isOpenAtLogin = () => app.getLoginItemSettings(LOGIN_ITEM).openAtLogin
function setOpenAtLogin(isOn: boolean): void {
  save({ opensAtLogin: isOn })
  // 开发和测试时不能让电脑以后一登录就打开它。
  if (app.isPackaged && !shellDir) app.setLoginItemSettings({ ...LOGIN_ITEM, openAtLogin: isOn })
}

// 选用途

/** 请用户选一个文件夹。没选就返回 null。 */
async function pickFolder(buttonLabel: string): Promise<string | null> {
  const options = { properties: ['openDirectory' as const, 'createDirectory' as const], buttonLabel }
  const { filePaths } = await dialog.showOpenDialog(window.browserWindow!, options)
  return filePaths[0] ?? null
}

function insist(problem: string | null): void {
  if (problem) throw new Error(problem)
}

async function pickPlace() {
  const picked = await pickFolder('放在这里')
  if (!picked) return null
  const place = placeIn(picked)
  insist(problemWith(place.directory))
  return place
}

function becomeHost(directory: string): void {
  insist(problemWith(directory))
  makeWritable(directory)
  save({ use: { as: 'host', dataDir: directory } })
  setOpenAtLogin(true)
  startHosting()
  present()
}

async function joinHost(text: string): Promise<void> {
  const invite = findInvite(text)
  const url = findAddress(invite ?? text)
  if (!url) throw new Error('这不是邀请链接。请管理员在「团队」页发一个，整条粘贴进来。')
  save({ use: { as: 'member', url, hostId: await askHostId(url) } })
  window.load(invite ?? url)
}

/** 主机换了地址。先确认还是原来那台，再把登录密钥带过去。 */
async function moveTo(text: string): Promise<void> {
  const { use } = settings()
  const url = findAddress(text)
  if (use?.as !== 'member') return
  if (!url) throw new Error('这不像一个地址。它长这样：192.168.1.10')
  if ((await askHostId(url)) !== use.hostId) throw new Error('这是另一台主机，要用它发的邀请链接重新加入。')
  const { cookies } = session.defaultSession
  const [key] = await cookies.get({ url: use.url, name: LOGIN_COOKIE })
  if (key) {
    const { name, value, expirationDate } = key
    await cookies.set({
      url,
      name,
      value,
      httpOnly: true,
      sameSite: 'strict',
      ...(expirationDate && { expirationDate }),
    })
  }
  save({ use: { ...use, url } })
  present()
}

async function chooseAgain(): Promise<void> {
  const { use } = settings()
  if (!use) return present()
  const { response } = await ask({
    type: 'question',
    message: '重新选择这台电脑的用途？',
    detail:
      use.as === 'host'
        ? `主机会停下，其他人会断开。剧本不会删除，还在 ${use.dataDir}。以后再选「当主机」和这个文件夹，就能接着用。`
        : `现在连着的主机是 ${use.url}。以后想再连它，填这个地址就行，不用新的邀请链接。`,
    buttons: ['重新选择', '取消'],
    cancelId: 1,
  })
  if (response !== 0) return
  setOpenAtLogin(false)
  await stopHosting()
  save({ use: undefined })
  present()
}

// 备份和恢复

const rememberBackupPlace = (dataDir: string, directory: string) =>
  save({ backupTo: { ...settings().backupTo, [dataDir]: directory } })

/** 换备份的位置，马上往那里做一次。 */
async function chooseBackupPlace(): Promise<void> {
  const { use } = settings()
  if (use?.as !== 'host') throw new Error('备份的位置要在主机那台电脑上换。')
  const picked = await pickFolder('备份到这里')
  if (!picked) return
  const directory = await backupPlaceIn(picked)
  insist(problemWithBackup(directory))
  makeWritable(directory)
  rememberBackupPlace(use.dataDir, directory)
  host.backUpTo(directory)
}

/** 这几个文件夹里，第一个有备份的。 */
async function firstWithBackups(directories: string[]): Promise<BackupPlace | null> {
  for (const directory of directories) {
    const backups = await findBackups(directory)
    if (backups.length > 0) return { directory, backups }
  }
  return null
}

async function suggestRestore() {
  const { use, backupTo } = settings()
  const dataDir = use?.as === 'host' ? use.dataDir : DEFAULT_DATA_DIR
  const chosen = backupTo?.[dataDir]
  const known = [...(chosen ? [chosen] : []), join(dataDir, NEARBY_BACKUPS)]
  // NAS 没有连上、没有权限时，让用户自己选。
  return { from: await firstWithBackups(known).catch(() => null), to: freePlace(dataDir) }
}

async function pickBackups(): Promise<BackupPlace | null> {
  const picked = await pickFolder('选这个文件夹')
  if (!picked) return null
  const found = await firstWithBackups([picked, join(picked, BACKUP_FOLDER), join(picked, NEARBY_BACKUPS)])
  if (!found) {
    throw new Error(`这里没有 Plume 的备份。请选「${BACKUP_FOLDER}」那个文件夹，或者原来主机上存剧本的文件夹。`)
  }
  return found
}

async function pickFreePlace(): Promise<string | null> {
  const picked = await pickFolder('放在这里')
  if (!picked) return null
  const directory = freePlace(picked)
  insist(problemWith(directory))
  return directory
}

/** 恢复一份备份，这台电脑从此当主机。 */
async function restore({ sender }: IpcMainInvokeEvent, { from, name, to }: RestoreChoice): Promise<void> {
  insist(problemWith(to))
  makeWritable(to)
  const backup = (await findBackups(from)).find((one) => one.name === name)
  if (!backup) throw new Error('这份备份找不到了，那块硬盘或 NAS 可能断开了。')
  const { damagedImages } = await restoreBackup(from, backup, to, reportTo(sender))

  const { use, backupTo } = settings()
  const wasHost = use?.as === 'host'
  // 主机还是这一台，原来选过的位置照旧。
  const chosen = wasHost ? backupTo?.[use.dataDir] : undefined
  if (chosen) rememberBackupPlace(to, chosen)
  becomeHost(to)
  // 备份在别的硬盘或 NAS 上的，以后也该放在那里。但要先问：只是来试一试的，放过去会和真正的主机混在一起，
  // 出事时分不清哪份是真的。
  const canStay = from !== chosen && statSync(from).dev !== statSync(to).dev && problemWithBackup(from) === null
  const notes = [
    '那次备份以后写的内容不在里面。',
    !wasHost &&
      '同事连不上时，把「设置」里「主机」那一页上的地址发给他们，在 Plume 里填进去就能接着用，不用重新加入。用浏览器打开的人，要重新发一次邀请。',
    !wasHost && '原来的主机别再打开，不然会有两份不一样的剧本。',
    damagedImages > 0 && `有 ${damagedImages} 张图片在备份里也坏了，没有恢复。`,
    canStay && `以后也备份到 ${from} 吗？只是试一试，或者只想取回几份剧本，就先不要，免得和真正的主机混在一起。`,
  ]
  void tell({
    message: wasHost ? '恢复好了' : '恢复好了，这台电脑现在是主机',
    detail: notes.filter(Boolean).join('\n\n'),
    ...(canStay && { buttons: ['以后也备份到那里', '先不要'], cancelId: 1 }),
  }).then(({ response }) => {
    if (!canStay || response !== 0) return
    rememberBackupPlace(to, from)
    host.backUpTo(from)
  })
}

// 更新

/** 主机更新自己。先把新版准备好再停主机，准备的时候大家照常写。 */
async function upgradeHost(file: string): Promise<void> {
  const wasOpen = window.browserWindow !== null
  try {
    const { version, install } = await prepareUpgrade(createReadStream(file))
    isUpgrading = true
    // 先关窗口。这台电脑上刚写的内容，趁主机还在都存好。
    await window.close({ force: true })
    await host.stop()
    save({ openHidden: !wasOpen, upgradingTo: version })
    await install()
    await leave()
  } catch (error) {
    failedUpgrade = explain(error)
    isUpgrading = false
    save({ openHidden: false, upgradingTo: undefined })
    if (host.isRunning) {
      host.send({ t: 'install-failed', message: failedUpgrade })
      failedUpgrade = null
    } else {
      startHosting()
      if (wasOpen) open()
    }
  }
}

/** 成员的外壳旧了，从主机取安装包来更新。 */
async function upgradeMember({ sender }: IpcMainInvokeEvent): Promise<void> {
  const url = hostUrl()!
  const [key] = await session.defaultSession.cookies.get({ url, name: LOGIN_COOKIE })
  const headers = { cookie: `${LOGIN_COOKIE}=${key?.value}` }
  const response = await fetch(url + UPGRADE_PACKAGE_PATH, { headers }).catch(() => null)
  if (!response?.ok || !response.body) throw new Error('没有从主机取到安装包，请再试一次。')
  const { version, install } = await prepareUpgrade(response.body, reportTo(sender))
  // 换不上去就说明原因，窗口还开着，照常用。
  await install()
  save({ upgradingTo: version })
  isUpgrading = true
  await window.close({ force: true })
  await leave()
}

// 退出

async function leave(): Promise<void> {
  isLeaving = true
  await session.defaultSession.cookies.flushStore()
  session.defaultSession.flushStorageData()
  app.exit()
}

/** 先关窗口，页面上有没存好的内容会问；再让主机存好退出。 */
async function quit(): Promise<void> {
  if (isLeaving) return
  // 先记下是在退出，关窗口时才不会说「还在后台运行」。
  isLeaving = true
  if (!(await window.close())) {
    isLeaving = false
    return
  }
  await stopHosting()
  await leave()
}

async function askToQuit(): Promise<void> {
  if (host.isRunning) {
    const { response } = await ask({
      type: 'question',
      message: '退出后，其他人会断开',
      detail: '他们正在写的内容会留在自己的窗口里，等主机再打开时自动补上。',
      buttons: ['退出', '取消'],
      cancelId: 1,
    })
    if (response !== 0) return
  }
  await quit()
}

// 页面叫外壳做事

/** 出错时把原因当结果带回去。直接抛出的话，Electron 会在前面加上一串英文。 */
function answer<A extends unknown[]>(
  name: string,
  isAllowed: (url: string) => boolean,
  run: (event: IpcMainInvokeEvent, ...args: A) => unknown,
): void {
  ipcMain.handle(name, async (event, ...args) => {
    if (!event.senderFrame || !isAllowed(event.senderFrame.url)) return { error: '这个页面不能这样做' }
    try {
      return { value: await run(event, ...(args as A)) }
    } catch (error) {
      return { error: explain(error) }
    }
  })
}

function listenToPages(): void {
  answer('local:now', isLocalUrl, () => window.currentScreen)
  answer('local:pickPlace', isLocalUrl, pickPlace)
  answer('local:becomeHost', isLocalUrl, (_event, directory: string) => becomeHost(directory))
  answer('local:suggestRestore', isLocalUrl, suggestRestore)
  answer('local:pickBackups', isLocalUrl, pickBackups)
  answer('local:pickFreePlace', isLocalUrl, pickFreePlace)
  answer('local:restore', isLocalUrl, restore)
  answer('local:join', isLocalUrl, (_event, text: string) => joinHost(text))
  answer('local:retry', isLocalUrl, () => {
    if (host.failure) startHosting()
    present()
  })
  answer('local:moveTo', isLocalUrl, (_event, text: string) => moveTo(text))
  answer('local:chooseAgain', isLocalUrl, chooseAgain)
  answer('local:openLog', isLocalUrl, () => shell.openPath(logFile()))

  const about = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8')) as { shell: string }
  ipcMain.on('plume:about', (event) => {
    event.returnValue = {
      target: targetOf(process),
      version: app.getVersion(),
      shell: about.shell,
      isHost: settings().use?.as === 'host',
    } satisfies Partial<ShellBridge>
  })
  answer('plume:upgrade', isHostUrl, upgradeMember)
  answer('plume:join', isHostUrl, (_event, link: string) => joinHost(link))
  answer('plume:chooseAgain', isHostUrl, chooseAgain)
  answer('plume:chooseBackupPlace', isHostUrl, chooseBackupPlace)
}

// 启动

/** 不在「应用程序」文件夹里时，比如直接在安装包里打开，先移进去再用。移好以后会从那里重新打开。 */
async function moveIntoPlace(): Promise<boolean> {
  if (!app.isPackaged || !isMac || isInPlace()) return true
  const { response } = await dialog.showMessageBox({
    message: '把 Plume 放进「应用程序」文件夹',
    detail: '放进去才能正常使用和更新。如果那里已经有旧版，会换成这一个，剧本不受影响。',
    buttons: ['放进去并打开', '退出'],
    cancelId: 1,
  })
  if (response === 0) {
    try {
      if (app.moveToApplicationsFolder()) return false
    } catch (error) {
      await tell({ message: '没有放成功，请自己把它拖进「应用程序」文件夹', detail: explain(error) })
    }
  }
  app.exit()
  return false
}

async function start(): Promise<void> {
  openLog()
  if (!(await moveIntoPlace())) return
  cleanUpgrade()

  serveLocalPages()

  const { defaultSession } = session
  // 窗口访问主机不走系统代理，电脑上开着代理软件时也连得上。主机去 GitHub 取新版要走，所以不能整个关掉。
  await defaultSession.setProxy({ mode: 'direct' })
  // 只允许复制和全屏，其他权限这个应用都用不到。
  const isPermitted = (name: string) => name === 'clipboard-sanitized-write' || name === 'fullscreen'
  defaultSession.setPermissionRequestHandler((_contents, name, done) => done(isPermitted(name)))
  defaultSession.setPermissionCheckHandler((_contents, name) => isPermitted(name))
  // 登录密钥马上写进硬盘。邀请码只能用一次，刚加入就断电的话不能重来。
  defaultSession.cookies.on('changed', () => void defaultSession.cookies.flushStore())
  defaultSession.on('will-download', (_event, item) =>
    item.setSaveDialogOptions({ defaultPath: join(app.getPath('downloads'), item.getFilename()) }),
  )

  Menu.setApplicationMenu(applicationMenu(() => void askToQuit()))
  listenToPages()
  // Mac 关机、注销时不用问，但要让系统等一下，存好马上就退。类型里漏写了 event，文档里有。
  powerMonitor.on('shutdown', ((event: { preventDefault(): void }) => {
    event.preventDefault()
    void quit()
  }) as () => void)
  app.on('activate', open)
  app.on('second-instance', (_event, _argv, _directory, data) => {
    if ((data as { quit?: boolean }).quit) void quit()
    else open()
  })

  const { use, openHidden, upgradingTo } = settings()
  save({ openHidden: false, upgradingTo: undefined })
  if (upgradingTo && upgradingTo !== app.getVersion()) {
    const reason = '安装程序没有换成新版。请再试一次，还不行就手动运行新版的安装包。'
    // 主机的原因显示在页面上，点更新的人不一定在这台电脑前。
    if (use?.as === 'host') failedUpgrade = reason
    else void tell({ type: 'error', message: `没有更新到 ${upgradingTo}`, detail: reason })
  }
  startHosting()
  const isHidden = openHidden || process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin
  if (use?.as !== 'host' || !isHidden) open()
}

/** 安装和卸载程序会带着 --quit 再启动一次，让开着的那个存好退出，等它退完。 */
async function quitTheOther(): Promise<void> {
  const deadline = Date.now() + QUIT_TIMEOUT_MS
  while (!app.requestSingleInstanceLock({ quit: true }) && Date.now() < deadline) await wait(300)
  app.exit()
}

app.on('browser-window-created', (_event, created) => {
  created.setMenuBarVisibility(false)
  guard(created.webContents, isHostUrl)
})
// 关掉窗口以后怎么办由 MainWindow 的 onClosed 决定。有人听着这个事件，Electron 就不会自己退出。
app.on('window-all-closed', () => {})
app.on('before-quit', (event) => {
  // 真正退出都由 leave() 来做，它不会触发这个事件。正在存的时候又按一次退出，也要等存完。
  event.preventDefault()
  if (!isLeaving) void askToQuit()
})

if (process.argv.includes('--quit')) void quitTheOther()
else if (!app.requestSingleInstanceLock({})) app.exit()
else void app.whenReady().then(start)
