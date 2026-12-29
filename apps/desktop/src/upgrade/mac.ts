import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'

const run = (command: string, args: string[]) =>
  promisify(execFile)(command, args).catch((cause: unknown) => {
    throw new Error('安装包打不开，或者里面的应用不完整。请重新拿一份升级包。', { cause })
  })

/** 应用本身，一般是 /Applications/Plume.app。 */
const appPath = () => join(app.getPath('exe'), '../../..')
/** 新版先用这个开头的隐藏名字放在旧应用旁边。在同一个文件夹里，最后的替换就只是改个名字。 */
const BESIDE = '.Plume-'

/** 直接在安装包里打开，或者被系统放到临时位置运行，都不能就地升级，开机启动也会失效。 */
export const isInPlace = () => !/^\/Volumes\/|\/AppTranslocation\//.test(appPath())

/** 应用所在的位置能不能换成新版，不能就抛出原因。 */
export function checkReplaceable(): void {
  if (!isInPlace()) throw new Error('请先把 Plume 拖进「应用程序」文件夹，再从那里打开。')
  try {
    accessSync(dirname(appPath()), constants.W_OK)
  } catch {
    throw new Error('这个账号没有权限替换 Plume，请用管理员账号手动安装新版。')
  }
}

/** 取出新版，放到旧应用旁边，检查好。返回的函数把它换上去。 */
export async function prepareMac(dmg: string, version: string): Promise<() => void> {
  const folder = dirname(appPath())
  // 上次升级到一半留下的。
  for (const name of readdirSync(folder)) {
    if (name.startsWith(BESIDE)) rmSync(join(folder, name), { recursive: true, force: true })
  }
  const next = join(folder, `${BESIDE}${version}.app`)
  const mount = join(dirname(dmg), 'mount')
  mkdirSync(mount)
  await run('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, dmg])
  try {
    await run('/usr/bin/ditto', [join(mount, 'Plume.app'), next])
  } finally {
    await run('/usr/bin/hdiutil', ['detach', '-force', mount])
  }
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', next])
  const info = join(next, 'Contents/Info.plist')
  const { stdout } = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', info])
  if (stdout.trim() !== version) throw new Error('升级包里的应用和说明的版本对不上，不能安装。')

  return () => {
    const old = join(folder, `${BESIDE}old.app`)
    renameSync(appPath(), old)
    try {
      renameSync(next, appPath())
    } catch (error) {
      renameSync(old, appPath())
      throw error
    }
    reopenAfterExit(old)
  }
}

/** 等这个应用退出，删掉旧的，打开新的。用系统的 open 打开，和用户自己双击一样。 */
function reopenAfterExit(old: string): void {
  const script = `
    while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
    rm -rf "$2"
    for i in 1 2 3 4 5; do
      open -n \${PLUME_SHELL_DIR:+--env "PLUME_SHELL_DIR=$PLUME_SHELL_DIR"} "$3" && exit
      sleep 1
    done`
  const args = ['-c', script, 'sh', String(process.pid), old, appPath()]
  spawn('/bin/sh', args, { detached: true, stdio: 'ignore' }).unref()
}
