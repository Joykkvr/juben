import { createPublicKey } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions, targetOf } from '@juben/shell'
import { extractInstaller } from '@juben/shell/upgrade'
import { app } from 'electron'
import { UPGRADE_KEY } from '../files.ts'
import { checkReplaceable, prepareMac } from './mac.ts'
import { installWindows } from './windows.ts'

const isMac = process.platform === 'darwin'
const directory = () => join(app.getPath('userData'), 'upgrade')

/** 清掉上次升级留下的安装包。Windows 上安装程序可能还没退完，删不掉就下次再删。 */
export function cleanUpgrade(): void {
  try {
    rmSync(directory(), { recursive: true, force: true })
  } catch {
    // 下次打开时再清。
  }
}

interface Prepared {
  version: string
  /** 把新版换上去，并安排好在应用退出后重新打开。做完要马上退出。 */
  install: () => void | Promise<void>
}

/** 从升级包里取出给这台电脑用的安装包，检查好，放在一边。做这些的时候应用照常使用，出错也没有影响。 */
export async function prepareUpgrade(
  source: AsyncIterable<Uint8Array>,
  onProgress?: (done: number) => void,
): Promise<Prepared> {
  if (!app.isPackaged) throw new Error('这是开发时运行的应用，不能覆盖安装。')
  if (isMac) checkReplaceable()
  cleanUpgrade()
  mkdirSync(directory(), { recursive: true })

  const file = join(directory(), isMac ? 'Plume.dmg' : 'Plume-setup.exe')
  const key = createPublicKey(readFileSync(UPGRADE_KEY))
  const { version } = await extractInstaller(source, key, targetOf(process), file, onProgress)
  // 旧版的签名也是对的。不拦的话，别人可以拿有漏洞的旧版来顶替。
  if (compareVersions(version, app.getVersion()) < 0) {
    throw new Error(`升级包是 ${version}，比现在的 ${app.getVersion()} 还旧，不能安装。`)
  }
  return { version, install: isMac ? await prepareMac(file, version) : () => installWindows(file) }
}
