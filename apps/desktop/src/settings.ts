import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_PORT } from '@juben/shell'
import { app } from 'electron'
import type { Rectangle } from 'electron'

export interface Settings {
  /** 这台电脑的用途。还没选过就没有。 */
  use?: { as: 'host'; dataDir: string } | { as: 'member'; url: string; hostId: string } | undefined
  /** 当主机时用的端口。 */
  port: number
  /** 当主机时，哪个数据文件夹备份到哪里。没选过的就放在它自己里面。 */
  backupTo?: Record<string, string>
  /** 上次关窗口时的位置和大小。 */
  bounds?: Rectangle
  isMaximized?: boolean
  /** 用户打开了「开机启动」，是这一版登记的。没有打开就没有。 */
  loginItem?: string | undefined
  /** 0.5.4 以前自己登记开机启动时记在这里。现在不用了，看到就去掉。 */
  opensAtLogin?: boolean | undefined
  /** 已经说过「关掉窗口后主机还在运行」。 */
  knowsBackground?: boolean
  /** 更新前窗口是关着的，装好重新打开时也不要弹出来。 */
  openHidden?: boolean
  /** 退出时正要换成这一版。再打开时还不是它，就是没有装成。 */
  upgradingTo?: string | undefined
}

const file = () => join(app.getPath('userData'), 'settings.json')

function read(): Settings {
  try {
    return { port: DEFAULT_PORT, ...(JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>) }
  } catch {
    return { port: DEFAULT_PORT }
  }
}

let current: Settings | undefined
export const settings = (): Settings => (current ??= read())

export function save(changes: Partial<Settings>): void {
  current = { ...settings(), ...changes }
  mkdirSync(app.getPath('userData'), { recursive: true })
  // 先写到旁边再改名。写到一半断电，也不会剩下半个文件。
  writeFileSync(`${file()}.new`, JSON.stringify(current, null, 2))
  renameSync(`${file()}.new`, file())
}
