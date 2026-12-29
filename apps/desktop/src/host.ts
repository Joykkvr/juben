import type { HostMessage, ShellMessage } from '@juben/shell'
import { utilityProcess } from 'electron'
import type { UtilityProcess } from 'electron'
import { HOST_ENTRY } from './files.ts'
import { log } from './log.ts'

const CRASH_WINDOW_MS = 5 * 60_000
const MAX_RESTARTS = 3
const RESTART_DELAY_MS = 1000
/** 主机退出前要先存好。等了这么久还没退完，就强制结束。 */
const STOP_TIMEOUT_MS = 20_000

interface HostOptions {
  dataDir: string
  port: number
  backupTo: string | undefined
}

interface HostEvents {
  onReady(): void
  /** 启动不了，或者反复出错停下了。原因在 failure 里。 */
  onFailed(): void
  /** 管理员点了升级。 */
  onInstall(file: string): void
}

/** 在单独的进程里跑主机，意外退出就重新启动。窗口卡住或崩溃都不影响它。 */
export class Host {
  /** 能用了以后才有。 */
  address: { port: number; ownerKey: string } | null = null
  /** 没有启动成功的原因。isDamaged 是剧本数据坏了，再试也没有用，要从备份恢复。 */
  failure: { reason: string; isDamaged: boolean } | null = null
  private readonly events: HostEvents
  private options: HostOptions | null = null
  private child: UtilityProcess | null = null
  private restarting: NodeJS.Timeout | undefined
  private crashes: number[] = []

  constructor(events: HostEvents) {
    this.events = events
  }

  get isRunning(): boolean {
    return this.child !== null
  }

  start(options: HostOptions): void {
    this.options = options
    this.failure = null
    const args = ['--data', options.dataDir, '--port', String(options.port)]
    if (options.backupTo) args.push('--backup', options.backupTo)
    const child = utilityProcess.fork(HOST_ENTRY, args, { serviceName: 'Plume 主机', stdio: 'pipe' })
    this.child = child
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', (data) => log(String(data)))
    child.on('message', (message: HostMessage) => {
      if (message.t === 'install') this.events.onInstall(message.file)
      else if (message.t === 'failed') this.failure = { reason: message.message, isDamaged: message.isDamaged }
      else {
        this.address = message
        this.events.onReady()
      }
    })
    child.on('exit', (code) => {
      // 已经不归这里管的，是自己停掉的。
      if (this.child !== child) return
      this.child = null
      this.address = null
      if (!this.failure) this.restart(code)
      if (this.failure) this.events.onFailed()
    })
  }

  send(message: ShellMessage): void {
    this.child?.postMessage(message)
  }

  /** 换个地方备份，马上先做一次。 */
  backUpTo(directory: string): void {
    // 意外退出后重新启动时，也要用新的位置。
    if (this.options) this.options = { ...this.options, backupTo: directory }
    this.send({ t: 'back-up-to', directory })
  }

  /** 让主机存好再退出，退完才返回。 */
  async stop(): Promise<void> {
    clearTimeout(this.restarting)
    this.crashes = []
    const { child } = this
    if (!child) return
    this.child = null
    this.address = null
    const exited = new Promise((done) => child.once('exit', done))
    const force = setTimeout(() => child.pid && process.kill(child.pid, 'SIGKILL'), STOP_TIMEOUT_MS)
    child.postMessage({ t: 'stop' } satisfies ShellMessage)
    await exited
    clearTimeout(force)
  }

  private restart(code: number): void {
    log(`主机意外退出，代码 ${code}`)
    const now = Date.now()
    this.crashes = [...this.crashes.filter((at) => now - at < CRASH_WINDOW_MS), now]
    if (this.crashes.length > MAX_RESTARTS) {
      this.crashes = []
      this.failure = { reason: '主机反复意外退出，已经停下。具体原因在日志里。', isDamaged: false }
    } else {
      this.restarting = setTimeout(() => this.start(this.options!), RESTART_DELAY_MS)
    }
  }
}
