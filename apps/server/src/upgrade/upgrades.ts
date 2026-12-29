import type { KeyObject } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { pipeline } from 'node:stream/promises'
import type { Upgrade } from '@juben/contract'
import { newId } from '@juben/script'
import { compareVersions, targetOf } from '@juben/shell'
import { BadPackageError, checkPackage, peekPackage } from '@juben/shell/upgrade'
import type { Manifest } from '@juben/shell/upgrade'
import { isWhole } from '../db/damaged.ts'
import { ApiError } from '../errors.ts'

const MAX_PACKAGE_BYTES = 1024 ** 3
const tooLarge = () => new ApiError('too_large', '这个文件太大了，不是升级包')

export interface UpgradeOptions {
  /** 升级包存在哪个文件夹。 */
  directory: string
  /** 剧本数据的文件，升级之前检查一遍。 */
  database: string
  /** 主机现在的版本。 */
  version: string
  /** 核对升级包签名用的公钥。 */
  publicKey: KeyObject
  /** 请外壳装上这个升级包。主机不是由应用启动的就没有。 */
  install?: ((file: string) => void) | undefined
}

/** 管理员放在主机上的升级包。主机用它升级自己，其他人的应用也从这里取。 */
export class Upgrades {
  private readonly options: UpgradeOptions
  private current: { file: string; manifest: Manifest } | null = null
  private isInstalling = false
  private failure: string | null = null

  constructor(options: UpgradeOptions) {
    this.options = options
  }

  /** 接着用上次放的升级包。比主机旧的、没传完的都清掉。 */
  async open(): Promise<void> {
    const { directory, publicKey } = this.options
    await mkdir(directory, { recursive: true })
    for (const name of await readdir(directory)) {
      const file = join(directory, name)
      const manifest = name.endsWith('.upgrade') ? await peekPackage(file, publicKey).catch(() => null) : null
      if (manifest && !this.isOlder(manifest)) await this.use(file, manifest)
      else await rm(file, { force: true })
    }
  }

  get file(): string | null {
    return this.current?.file ?? null
  }

  get state(): Upgrade {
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
        : '升级包里没有适合主机那台电脑的安装包。'
    return reason ? { ...state, status: 'blocked', reason } : { ...state, status: 'ready' }
  }

  /** 收下一个升级包。先存到旁边，从头到尾核对过才换掉原来的。 */
  async receive(body: ReadableStream<Uint8Array> | null): Promise<void> {
    if (this.isInstalling) throw new ApiError('conflict', '主机正在升级，等升级完再换升级包')
    const { directory, publicKey, version } = this.options
    const file = join(directory, `${newId()}.upgrade`)
    const part = `${file}.part`
    try {
      await pipeline(body ? Readable.fromWeb(body) : Readable.from([]), limited, createWriteStream(part))
      const manifest = await checkPackage(part, publicKey)
      if (this.isOlder(manifest)) {
        throw new ApiError('invalid', `这个升级包是 ${manifest.version}，比主机现在的 ${version} 还旧`)
      }
      await rename(part, file)
      await this.use(file, manifest)
    } catch (error) {
      await rm(part, { force: true })
      throw error instanceof BadPackageError ? new ApiError('invalid', error.message) : error
    }
  }

  /** 开始升级主机。换成新版以后这个进程就没了，回来的是新的主机。 */
  install(): void {
    const { status, reason } = this.state
    if (status === 'installing') return
    if (status !== 'ready') throw new ApiError('conflict', reason ?? '主机已经是最新的了')
    // 坏的只是旧版本、评论时，现在的主机还能用。新版要改数据，碰到坏的会拒绝启动，那就连现在的内容也打不开了。
    if (!isWhole(this.options.database)) {
      const hint = '请先导出重要的剧本，再从以前的备份恢复。'
      throw new ApiError('conflict', `剧本数据有损坏的地方，换成新版会启动不了，所以没有升级。${hint}`)
    }
    this.isInstalling = true
    this.failure = null
    this.options.install!(this.current!.file)
  }

  /** 没有换成，还是原来的主机。 */
  failed(reason: string): void {
    this.isInstalling = false
    this.failure = reason
  }

  private isOlder({ version }: Manifest): boolean {
    return compareVersions(version, this.options.version) < 0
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
