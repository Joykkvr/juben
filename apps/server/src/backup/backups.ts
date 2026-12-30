import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { HostStatus } from '@juben/contract'
import { BackupError, NEARBY_BACKUPS } from '@juben/shell/backup'
import type { Db } from '../db/open.ts'
import { BACKUP_WORKER } from '../files.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import type { BackupJob, BackupResult, WorkerMessage } from './make.ts'

/** 每天几点。 */
const HOUR = 3
/** 隔这么久看一次到没到时候。不定一个到点才响的闹钟，电脑睡过去或者改了时间也不会错过。 */
const CHECK_MS = 60_000
/** 没做成的，隔这么久再试。 */
const RETRY_MS = 10 * 60_000
/** 这么久没有一点进展，就先算没做成，让人去看看。后来又动起来，做完了也算。 */
const STALL_MS = 10 * 60_000
/** 备份位置卡住时，做备份的线程停不下来。叫停以后最多等它这么久。 */
const HALT_MS = 2_000

interface BackupsOptions {
  db: Db
  dataDir: string
  version: string
  /** 备份到哪个文件夹，没说就放在数据文件夹里。 */
  directory?: string | undefined
  checkMs?: number | undefined
}

interface Last extends BackupResult {
  at: string
  directory: string
  version: string
}

/** 每天备份一次，管理员也能随时叫它做。同一时间只做一份。 */
export class Backups {
  private readonly options: BackupsOptions
  /** 没有选过位置时放在这里。 */
  private readonly nearby: string
  private directory: string
  private last: Last | null = null
  private failure: HostStatus['backup']['failure'] = null
  private running: Promise<void> | null = null
  /** 叫停正在做的。没有在做就是空的。 */
  private halt: (() => void) | null = null
  /** 还没有退出的线程。叫停以后还在，就是卡在读写里了。 */
  private readonly workers = new Set<Worker>()
  /** 做备份的线程最近一次说话的时间。 */
  private movedAt = 0
  private timer: NodeJS.Timeout | undefined
  private isClosing = false

  constructor(options: BackupsOptions) {
    this.options = options
    this.nearby = join(options.dataDir, NEARBY_BACKUPS)
    this.directory = options.directory ?? this.nearby
  }

  async open(): Promise<void> {
    const saved = await readSetting(this.options.db, SETTINGS.lastBackup)
    this.last = saved ? (JSON.parse(saved) as Last) : null
    this.timer = setInterval(() => this.check(new Date()), this.options.checkMs ?? CHECK_MS).unref()
  }

  get state(): HostStatus['backup'] {
    const { directory, nearby, last, failure } = this
    return {
      directory,
      isSameDisk: directory === nearby || (last?.directory === directory && last.isSameDisk),
      isRunning: this.running !== null,
      last: last && {
        at: last.at,
        directory: last.directory,
        missingImages: last.missingImages,
        damagedScripts: last.damagedScripts,
      },
      failure,
    }
  }

  /** 有线程卡在没有反应的备份位置上，叫不停。 */
  get isStuck(): boolean {
    return this.workers.size > 0
  }

  /** 马上做一次。正在做就不用再做。 */
  now(): void {
    if (this.running || this.isClosing) return
    const { directory } = this
    this.running = this.run(directory).finally(() => {
      this.running = null
      if (directory !== this.directory) this.now()
    })
  }

  /** 换个位置，马上往那里做一次。 */
  moveTo(directory: string): void {
    if (directory !== this.directory) {
      this.directory = directory
      this.failure = null
      // 正往原来的位置做的，不用做完了。
      this.halt?.()
    }
    this.now()
  }

  async close(): Promise<void> {
    this.isClosing = true
    clearInterval(this.timer)
    this.halt?.()
    await this.running
  }

  private check(now: Date): void {
    if (!this.running) {
      if (this.isDue(now)) this.now()
    } else if (!this.failure && now.getTime() - this.movedAt > STALL_MS) {
      const hint = '请看看那块硬盘或 NAS 是不是正常，主机的屏幕上有没有在等人点「允许」。'
      this.fail(`备份位置 ${this.directory} 一直没有反应。${hint}`)
    }
  }

  /** 上次做成以后又过了凌晨 3 点。换了位置、更新了也要做：更新后系统可能不让访问备份位置，早点知道。 */
  private isDue(now: Date): boolean {
    const { last, failure } = this
    if (failure) return Math.abs(now.getTime() - Date.parse(failure.at)) >= RETRY_MS
    if (!last || last.directory !== this.directory || last.version !== this.options.version) return true
    const latest = new Date(now)
    latest.setHours(HOUR, 0, 0, 0)
    if (latest > now) latest.setDate(latest.getDate() - 1)
    // 比现在还晚，是电脑的时间调过了。
    return Date.parse(last.at) < latest.getTime() || Date.parse(last.at) > now.getTime()
  }

  private async run(directory: string): Promise<void> {
    const { db, dataDir, version } = this.options
    try {
      // 还没有起团队名，没有东西可以备份。
      if ((await readSetting(db, SETTINGS.teamName)) === null) return
      // 只有默认的位置自己建。别的找不到，是那块硬盘或 NAS 没有连上。
      if (directory === this.nearby) mkdirSync(directory, { recursive: true })
      const at = new Date().toISOString()
      this.last = { ...(await this.work({ dataDir, directory, at, version })), at, directory, version }
      this.failure = null
      await writeSetting(db, SETTINGS.lastBackup, JSON.stringify(this.last))
      console.log(`备份好了，在 ${directory}`)
    } catch (error) {
      // 自己叫停的不算没做成。
      if (this.isClosing || directory !== this.directory) return
      if (!(error instanceof BackupError)) console.error('备份没有做成：', error)
      this.fail(error instanceof BackupError ? error.message : '出了意外的错，具体原因在日志里。')
    }
  }

  private fail(reason: string): void {
    this.failure = { at: new Date().toISOString(), reason }
  }

  /** 在单独的线程里做，等它退出了才返回，免得两个同时做。 */
  private async work(job: BackupJob): Promise<BackupResult> {
    if (this.isClosing) throw new Error('主机正在退出')
    const worker = new Worker(BACKUP_WORKER, { workerData: job })
    this.workers.add(worker)
    this.movedAt = Date.now()
    try {
      return await new Promise((done, fail) => {
        this.halt = () => {
          void worker.terminate()
          // 卡在读写那一步的，要等那一步有了结果才会退出。它已经不会再往下做，不用一直等。
          setTimeout(() => fail(new Error('做备份的线程停不下来')), HALT_MS)
        }
        let end = () => fail(new Error('做备份的线程意外停下了'))
        worker.on('message', (message: WorkerMessage) => {
          this.movedAt = Date.now()
          if (message.t === 'done') end = () => done(message.result)
          if (message.t === 'failed') end = () => fail(new BackupError(message.reason))
        })
        worker.on('error', (cause) => (end = () => fail(new Error('做备份的线程出错了', { cause }))))
        worker.on('exit', () => {
          this.workers.delete(worker)
          end()
        })
      })
    } finally {
      this.halt = null
    }
  }
}
