import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * 静默运行安装程序，它会先等应用退出，再换掉旧文件。装完由这条命令重新打开应用：没装成的话，打开的还是旧的。
 * 路径里可能有 & 这样的符号，所以放在环境变量里，免得被当成命令。
 */
export async function installWindows(setup: string): Promise<void> {
  const command = 'start /wait "" "%PLUME_SETUP%" /S --updated & start "" "%PLUME_APP%"'
  const cmd = join(process.env.SystemRoot!, 'System32', 'cmd.exe')
  const child = spawn(cmd, ['/d', '/s', '/c', `"${command}"`], {
    detached: true,
    windowsHide: true,
    windowsVerbatimArguments: true,
    stdio: 'ignore',
    // 不能留在应用自己的文件夹里，不然安装程序换不掉它。
    cwd: homedir(),
    env: { ...process.env, PLUME_SETUP: setup, PLUME_APP: app.getPath('exe') },
  })
  await once(child, 'spawn')
  child.unref()
}
