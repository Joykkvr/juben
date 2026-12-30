import { createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_PORT } from '@juben/shell'
import type { HostMessage, ShellMessage } from '@juben/shell'
import { newSecret } from './auth/secrets.ts'
import { DamagedDataError } from './db/damaged.ts'
import { UPGRADE_KEY_FILE, VERSION, WEB_DIR } from './files.ts'
import { startServer } from './server.ts'
import type { Fetch } from './upgrade/releases.ts'

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: join(homedir(), 'plume') },
    port: { type: 'string', default: String(DEFAULT_PORT) },
    'owner-key': { type: 'string', default: newSecret() },
    backup: { type: 'string' },
  },
})
const ownerKey = values['owner-key']

/** 由桌面应用启动时，用它和外壳说话。直接用 Node 启动时没有。 */
const shell = (
  process as {
    parentPort?: {
      on(event: 'message', listener: (event: { data: ShellMessage }) => void): void
      postMessage(message: HostMessage): void
    }
  }
).parentPort

/** 去 GitHub 取新版的几种办法。先按系统的网络设置：能上 GitHub 的电脑常常开着代理软件。代理坏了再直接连。 */
async function waysOut(): Promise<Fetch[]> {
  const { net } = await import('electron')
  return [(url, init) => net.fetch(url, init), fetch]
}

try {
  const server = await startServer({
    dataDir: values.data,
    port: Number(values.port),
    ownerKey,
    version: VERSION,
    webDir: WEB_DIR,
    upgradeKey: createPublicKey(readFileSync(UPGRADE_KEY_FILE)),
    install: shell && ((file) => shell.postMessage({ t: 'install', file })),
    ways: shell && (await waysOut()),
    backupDir: values.backup && resolve(values.backup),
  })
  console.log(`主机已启动，数据在 ${values.data}`)

  let closing = false
  const stop = () => {
    if (closing) return
    closing = true
    console.log('正在保存并退出……')
    void server.close().then(() => {
      // 有线程卡在没有反应的 NAS 上时，process.exit 会一直等它。该存的都存好了，不用等。
      if (server.isStuck()) process.kill(process.pid, 'SIGKILL')
      process.exit(0)
    })
  }
  // 关掉终端窗口（Windows 上是命令行窗口）时收到的是 SIGHUP。
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop)

  if (shell) {
    shell.on('message', ({ data }) => {
      if (data.t === 'stop') stop()
      else if (data.t === 'install-failed') server.installFailed(data.message)
      else server.backUpTo(data.directory)
    })
    shell.postMessage({ t: 'ready', port: server.port, ownerKey })
  } else {
    console.log(`在这台电脑上打开：http://127.0.0.1:${server.port}/owner#${ownerKey}`)
    console.log('同事加入：打开上面的链接后，在「成员」页生成邀请链接')
  }
} catch (error) {
  const failure = error as NodeJS.ErrnoException
  const message = failure.code === 'EADDRINUSE' ? `端口 ${values.port} 被别的程序占用了，请先关掉它。` : failure.message
  console.error(`主机启动失败：${message}`)
  shell?.postMessage({ t: 'failed', message, isDamaged: error instanceof DamagedDataError })
  process.exit(1)
}
