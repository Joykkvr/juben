import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { DATABASE_FILE } from '@juben/shell'
import { findBackups } from '@juben/shell/backup'

/** 主机的数据放在哪个文件夹。 */
export interface Place {
  directory: string
  /** 里面已经有剧本了，会接着用。 */
  hasData: boolean
}

const SYNCED =
  /^(onedrive|dropbox|google ?drive|icloud|mobile documents|cloudstorage|nutstore|坚果云|baidu(sync|net)disk|百度(网盘|云)|wps ?(云盘|drive|cloud)|creative cloud files)/i
/** macOS 对这几个文件夹单独问权限，而且应用每次升级后都要重新问。没人在旁边点「允许」，主机就打不开。 */
const GUARDED_ON_MAC = ['Desktop', 'Documents', 'Downloads']

/** 文件夹可能还没建，就看它上面已经有的那一层实际在哪。映射成盘符的网络盘，在这里会变回 \\服务器\共享。 */
function realPath(directory: string): string {
  if (existsSync(directory)) return realpathSync.native(directory)
  const parent = dirname(directory)
  return parent === directory ? directory : join(realPath(parent), basename(directory))
}

const isSynced = (path: string) => path.split(/[\\/]/).some((part) => SYNCED.test(part))
const isGuarded = (path: string) =>
  process.platform === 'darwin' && GUARDED_ON_MAC.includes(relative(realpathSync(homedir()), path).split('/')[0]!)

/** 数据放在这里会出什么问题，没有问题就返回 null。 */
export function problemWith(directory: string): string | null {
  const path = realPath(directory)
  if (isSynced(path)) {
    return '这个文件夹会自动同步到网上，剧本放在里面容易损坏。请换一个只在这台电脑上的文件夹。'
  }
  if (path.startsWith('\\\\')) return '这个文件夹在网络上，剧本放在里面容易损坏。请换一个在这台电脑上的文件夹。'
  if (process.platform === 'darwin' && path.startsWith('/Volumes/')) {
    return '请放在这台电脑自己的硬盘里，不要放在网络盘或外接硬盘上。'
  }
  if (isGuarded(path)) {
    return '请不要放在「桌面」「文稿」「下载」里。macOS 会反复询问能不能访问，没人点允许时主机就打不开。'
  }
  return null
}

/** 备份放在这里会出什么问题，没有问题就返回 null。网络盘和外接硬盘都可以，正该放在那里。 */
export function problemWithBackup(directory: string): string | null {
  const path = realPath(directory)
  if (isSynced(path)) return '这个文件夹会自动同步到网上，剧本会跟着传出公司。请换一个。'
  if (isGuarded(path)) {
    return '请不要放在「桌面」「文稿」「下载」里。macOS 会反复询问能不能访问，没人点允许时就备份不了。'
  }
  return null
}

const hasData = (directory: string) => existsSync(join(directory, DATABASE_FILE))
const isEmpty = (directory: string) =>
  !existsSync(directory) || readdirSync(directory).every((name) => name.startsWith('.'))

/** 选中的文件夹里有别的东西时，在里面另建一个，不和别的文件混在一起。 */
export function placeIn(picked: string): Place {
  const directory = hasData(picked) || isEmpty(picked) ? picked : join(picked, 'plume')
  return { directory, hasData: hasData(directory) }
}

/** 恢复出来的剧本放在哪里：一个空文件夹。选中的已经有剧本时，在旁边另建一个。 */
export function freePlace(picked: string): string {
  const { directory } = placeIn(picked)
  let free = directory
  for (let n = 2; !isEmpty(free); n++) free = `${directory} ${n}`
  return free
}

/** 备份放在选中文件夹里的这个地方，不和别的文件混在一起。 */
export const BACKUP_FOLDER = 'Plume 备份'

/** 选中的已经是放备份的地方，就直接用。 */
export async function backupPlaceIn(picked: string): Promise<string> {
  const isOurs = basename(picked) === BACKUP_FOLDER || (await findBackups(picked)).length > 0
  return isOurs ? picked : join(picked, BACKUP_FOLDER)
}

/** 建好文件夹，并且真的写一次：有的文件夹看得到，但写不进去。 */
export function makeWritable(directory: string): void {
  try {
    mkdirSync(directory, { recursive: true })
    rmSync(mkdtempSync(join(directory, '.try-')), { recursive: true })
  } catch {
    throw new Error('这个文件夹写不进去，请换一个。')
  }
}
