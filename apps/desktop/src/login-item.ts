import { app } from 'electron'
import { save, settings } from './settings.ts'

const isMac = process.platform === 'darwin'
/** 开发和测试时只记在设置里，不去登记，不然电脑以后一登录就打开它。 */
const isInstalled = app.isPackaged && !process.env.PLUME_SHELL_DIR
/** Windows 靠这个参数知道是登录时打开的，Mac 上系统会说。 */
const LOGIN_ITEM = { args: ['--hidden'] }

function register(openAtLogin: boolean): void {
  if (isInstalled) app.setLoginItemSettings({ ...LOGIN_ITEM, openAtLogin })
}

/** 登录电脑时会不会自动打开。以系统里登记的为准，用户也可能在系统设置、任务管理器里关掉。 */
export function isOpenAtLogin(): boolean {
  if (!isInstalled) return settings().loginItem !== undefined
  const { openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings(LOGIN_ITEM)
  return openAtLogin && (isMac || executableWillLaunchAtLogin)
}

export function setOpenAtLogin(isOn: boolean): void {
  register(isOn)
  save({ loginItem: isOn ? app.getVersion() : undefined })
  if (isOn && !isOpenAtLogin()) {
    const place = isMac ? '系统设置 → 通用 → 登录项' : '设置 → 应用 → 启动'
    throw new Error(`系统没有同意。请到这台电脑的「${place}」里打开 Plume。`)
  }
}

/** 每次启动时核对一次。 */
export function checkLoginItem(): void {
  const { opensAtLogin, loginItem } = settings()
  if (opensAtLogin !== undefined) {
    // 0.5.4 以前一当主机就登记，没有问过用户。现在要用户自己打开，那时登记的去掉。
    register(false)
    save({ opensAtLogin: undefined })
  }
  if (loginItem === undefined) return
  // Mac 上换成新版以后，系统不一定还认原来登记的，没有了就再登记一次。
  // 没换版本也没有了，是用户在系统设置里去掉的，照用户的来。
  if (isMac && loginItem !== app.getVersion() && !isOpenAtLogin()) register(true)
  save({ loginItem: isOpenAtLogin() ? app.getVersion() : undefined })
}
