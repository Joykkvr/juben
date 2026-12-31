import type { KeyObject } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { pipeline } from 'node:stream/promises'
import { setTimeout as wait } from 'node:timers/promises'
import type { Upgrade } from '@juben/contract'
import { newId } from '@juben/script'
import { compareVersions, packageName, patchName, targetOf } from '@juben/shell'
import type { Release } from '@juben/shell'
import { applyPatch } from '@juben/shell/patch'
import { BadPackageError, checkPackage, peekPackage } from '@juben/shell/upgrade'
import type { Manifest } from '@juben/shell/upgrade'
import { isWhole } from '../db/damaged.ts'
import { ApiError } from '../errors.ts'
import { MAX_PACKAGE_BYTES, Releases } from './releases.ts'
import type { Fetch, ReleasePatience } from './releases.ts'

const tooLarge = () => new ApiError('too_large', '这个文件太大了，不是更新包')

export interface UpgradeOptions {
  /** 更新包存在哪个文件夹。 */
  directory: string
  /** 剧本数据的文件，更新之前检查一遍。 */
  database: string
  /** 主机现在的版本。 */
  version: string
  /** 核对更新包签名用的公钥。 */
  publicKey: KeyObject
  /** 请外壳装上这个更新包。主机不是由应用启动的就没有。 */
  install?: ((file: string) => void) | undefined
  /** 去 GitHub 取新版时，几种上网的办法。 */
  ways: readonly Fetch[]
  patience: ReleasePatience
}

/** 正在从 GitHub 下载：这个文件有多大，下了多少，从 0 到 1。 */
interface Downloading {
  size: number
  done: number
  stop: AbortController
  work: Promise<void>
}
/** 从这一版里取一个文件，存到 file。 */
type Get = (name: string, size: number, file: string) => Promise<void>

/** 主机上的更新包，管理员自己放的，或者从 GitHub 下载的。主机用它更新自己，其他人的应用也从这里取。 */
export class Upgrades {
  private readonly options: UpgradeOptions
  private readonly releases: Releases
  private current: { file: string; manifest: Manifest } | null = null
  private isInstalling = false
  private failure: string | null = null
  /** GitHub 上最新的那一版，不一定比主机新。 */
  private release: Release | null = null
  private checkedAt: string | null = null
  private checkFailure: string | null = null
  private checking: Promise<void> | null = null
  private download: Downloading | null = null
  /** 主机要退出时，停下所有等着外面的。 */
  private readonly closing = new AbortController()

  constructor(options: UpgradeOptions) {
    this.options = options
    this.releases = new Releases(options.ways, options.patience)
  }

  /** 接着用上次放的更新包。比主机旧的、没传完的都清掉。随后隔一阵去看一次有没有新版。 */
  async open(): Promise<void> {
    const { directory, publicKey } = this.options
    await mkdir(directory, { recursive: true })
    for (const name of await readdir(directory)) {
      const file = join(directory, name)
      const manifest = name.endsWith('.upgrade') ? await peekPackage(file, publicKey).catch(() => null) : null
      if (manifest && !this.isOlder(manifest)) await this.use(file, manifest)
      else await rm(file, { force: true })
    }
    if (this.options.install) void this.watch().catch(() => {})
  }

  /** 主机要退出了。下到一半的不要了。 */
  async close(): Promise<void> {
    this.closing.abort()
    await this.checking
    await this.download?.work
  }

  get file(): string | null {
    return this.current?.file ?? null
  }

  get state(): Omit<Upgrade, 'news'> {
    const { version } = this.options
    const { manifest } = this.current ?? {}
    const state = {
      version,
      package: manifest
        ? { version: manifest.version, installers: manifest.installers.map(({ target, shell }) => ({ target, shell })) }
        : null,
      reason: this.failure,
    }
    if (!manifest || manifest.version === version) return { ...state, status: 'current' }
    if (this.isInstalling) return { ...state, status: 'installing' }
    const reason = !this.options.install
      ? '主机不是用 Plume 应用打开的，请在那台电脑上手动换成新版。'
      : manifest.installers.some(({ target }) => target === targetOf(process))
        ? null
        : '更新包里没有适合主机那台电脑的安装包。'
    return reason ? { ...state, status: 'blocked', reason } : { ...state, status: 'ready' }
  }

  get news(): Upgrade['news'] {
    if (!this.options.install) return null
    const { newer } = this
    return {
      release: newer && { version: newer.version, notes: newer.notes, size: this.download?.size ?? this.sizeOf(newer) },
      done: this.download?.done ?? null,
      checkedAt: this.checkedAt,
      failure: this.checkFailure,
    }
  }

  /** 去 GitHub 看一次，看完才返回。正在看就一起等。 */
  check(): Promise<void> {
    if (!this.options.install) return Promise.resolve()
    return (this.checking ??= this.look().finally(() => (this.checking = null)))
  }

  /** 收下管理员放的更新包。 */
  async receive(body: ReadableStream<Uint8Array> | null): Promise<void> {
    if (this.isInstalling) throw new ApiError('conflict', '主机正在更新，等更新完再换更新包')
    await this.take((part) =>
      pipeline(body ? Readable.fromWeb(body) : Readable.from([]), limited, createWriteStream(part)),
    )
    // 正从 GitHub 下载的，不用等了。
    this.download?.stop.abort()
  }

  /** 更新主机。主机上还没有新版时，先在后台从 GitHub 下好，下好就自己装。 */
  install(): void {
    if (this.isInstalling || this.download) return
    const { newer } = this
    if (!newer) return this.installCurrent()
    // 等下完了才说装不了，就白等了。
    this.insistWhole()
    this.failure = null
    const stop = new AbortController()
    const download = { size: this.sizeOf(newer), done: 0, stop, work: Promise.resolve() }
    this.download = download
    download.work = this.fetchAndInstall(newer, download, AbortSignal.any([stop.signal, this.closing.signal]))
  }

  private async fetchAndInstall(release: Release, download: Downloading, signal: AbortSignal): Promise<void> {
    const { version } = release
    const get: Get = (name, size, file) => {
      Object.assign(download, { size, done: 0 })
      return this.releases.download({ version, name, size }, file, (done) => (download.done = done), signal)
    }
    try {
      if (!(await this.takePatched(release, get, signal))) {
        await this.take((part) => get(packageName(version), release.size, part), signal)
      }
      this.installCurrent()
    } catch (error) {
      if (!signal.aborted) this.failure = this.explain(error)
    } finally {
      this.download = null
    }
  }

  /** 只下变化的部分，和放着的那一版拼成完整的更新包。没有合适的小更新包，或者它用不了，就返回 false，改下整个。 */
  private async takePatched(release: Release, get: Get, signal: AbortSignal): Promise<boolean> {
    const patch = this.patchFor(release)
    if (!patch) return false
    const old = this.current!.file
    try {
      await this.take(async (part) => {
        const file = `${part}.patch`
        try {
          await get(patchName(release.version, patch.from), patch.size, file)
          await applyPatch(old, file, part, release.size, signal)
        } finally {
          await rm(file, { force: true })
        }
      }, signal)
      return true
    } catch (error) {
      if (signal.aborted) throw error
      console.error('小更新包用不了，改下整个：', error)
      return false
    }
  }

  /** 换成新版以后这个进程就没了，回来的是新的主机。 */
  private installCurrent(): void {
    const { status, reason } = this.state
    if (status !== 'ready') throw new ApiError('conflict', reason ?? '主机已经是最新的了')
    this.insistWhole()
    this.isInstalling = true
    this.failure = null
    this.options.install!(this.current!.file)
  }

  /** 坏的只是旧版本、评论时，现在的主机还能用。新版要改数据，碰到坏的会拒绝启动，那就连现在的内容也打不开了。 */
  private insistWhole(): void {
    if (isWhole(this.options.database)) return
    const hint = '请先导出重要的剧本，再从以前的备份恢复。'
    throw new ApiError('conflict', `剧本数据有损坏的地方，换成新版会启动不了，所以没有更新。${hint}`)
  }

  /** 没有换成，还是原来的主机。 */
  failed(reason: string): void {
    this.isInstalling = false
    this.failure = reason
  }

  private isOlder({ version }: Manifest): boolean {
    return compareVersions(version, this.options.version) < 0
  }

  /** 还没有放到主机上的新版。放着的更新包不会比主机旧，所以和它比就行。 */
  private get newer(): Release | null {
    const { version } = this.current?.manifest ?? this.options
    return this.release && compareVersions(this.release.version, version) > 0 ? this.release : null
  }

  /** 从放着的那一版更新到 release 的小更新包。刚装好的主机什么都没有放，就没有。 */
  private patchFor({ patches }: Release): Release['patches'][number] | undefined {
    return patches.find(({ from }) => from === this.current?.manifest.version)
  }

  /** 更新到 release 要下载多少。 */
  private sizeOf(release: Release): number {
    return (this.patchFor(release) ?? release).size
  }

  private async watch(): Promise<void> {
    const { checkMs, recheckMs } = this.options.patience
    for (;;) {
      await this.check()
      await wait(this.checkFailure ? recheckMs : checkMs, undefined, { signal: this.closing.signal, ref: false })
    }
  }

  private async look(): Promise<void> {
    try {
      this.release = await this.releases.latest(this.closing.signal)
      this.checkedAt = new Date().toISOString()
      this.checkFailure = null
    } catch (error) {
      this.checkFailure = this.explain(error)
    }
  }

  /** 给用户看的原因。没有想到的错只写进日志。 */
  private explain(error: unknown): string {
    if (error instanceof ApiError) return error.message
    console.error('取新版时出错：', error)
    return '主机出错了，请稍后再试'
  }

  /** 收下一个更新包。先让 fill 写到旁边，从头到尾核对过才换掉原来的。 */
  private async take(fill: (part: string) => Promise<void>, signal?: AbortSignal): Promise<void> {
    const { directory, publicKey, version } = this.options
    const file = join(directory, `${newId()}.upgrade`)
    const part = `${file}.part`
    try {
      await fill(part)
      const manifest = await checkPackage(part, publicKey)
      if (this.isOlder(manifest)) {
        throw new ApiError('invalid', `这个更新包是 ${manifest.version}，比主机现在的 ${version} 还旧`)
      }
      signal?.throwIfAborted()
      await rename(part, file)
      await this.use(file, manifest)
    } catch (error) {
      await rm(part, { force: true })
      throw error instanceof BadPackageError ? new ApiError('invalid', error.message) : error
    }
  }

  private async use(file: string, manifest: Manifest): Promise<void> {
    const previous = this.current
    this.current = { file, manifest }
    this.failure = null
    // 可能有人正在下载原来的那个，删不掉就等下次启动再清。
    if (previous) await rm(previous.file, { force: true }).catch(() => {})
  }
}

async function* limited(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  let size = 0
  for await (const chunk of chunks) {
    size += chunk.length
    if (size > MAX_PACKAGE_BYTES) throw tooLarge()
    yield chunk
  }
}
