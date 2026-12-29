import { spawn } from 'node:child_process'
import { once } from 'node:events'

/** 静默运行安装程序：它先等应用退出，换掉旧文件，再打开新的应用。 */
export async function installWindows(setup: string): Promise<void> {
  const child = spawn(setup, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' })
  await once(child, 'spawn')
  child.unref()
}
