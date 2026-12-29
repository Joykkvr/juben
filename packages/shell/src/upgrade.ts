import { createHash, sign, verify } from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

/**
 * 升级包是一个文件：
 *
 *   8 字节   固定的标记
 *   4 字节   清单长度，小端
 *   清单     JSON
 *   64 字节  对前面这些的 ed25519 签名
 *   安装包   按清单里的顺序，一个接一个
 *
 * 内网是明文 HTTP。安装前不验签，就等于让同一个网络里的任何人往所有电脑上装程序。
 */
const MARK = 'PLUMEUP1'
const MAX_MANIFEST_BYTES = 64 * 1024
const SIGNATURE_BYTES = 64

export interface Installer {
  /** 给哪种电脑用，见 targetOf。 */
  target: string
  /** 里面的外壳是哪一版，见 ShellBridge.shell。 */
  shell: string
  size: number
  sha256: string
}

export interface Manifest {
  version: string
  installers: Installer[]
}

type Chunks = AsyncIterable<Uint8Array>

/** 升级包有问题，message 可以直接给用户看。 */
export class BadPackageError extends Error {}
const incomplete = () => new BadPackageError('升级包不完整，请重新拿一份')

/** 从一股数据里按字节数取。 */
class Reader {
  private readonly source: AsyncIterator<Uint8Array>
  private rest: Uint8Array = new Uint8Array()

  constructor(source: Chunks) {
    this.source = source[Symbol.asyncIterator]()
  }

  /** 一块一块给出接下来的 size 个字节。 */
  async *stream(size: number): AsyncGenerator<Uint8Array> {
    for (let left = size; left > 0;) {
      if (await this.isAtEnd()) throw incomplete()
      const chunk = this.rest.subarray(0, left)
      this.rest = this.rest.subarray(chunk.length)
      left -= chunk.length
      yield chunk
    }
  }

  async take(size: number): Promise<Buffer> {
    const chunks: Uint8Array[] = []
    for await (const chunk of this.stream(size)) chunks.push(chunk)
    return Buffer.concat(chunks)
  }

  async isAtEnd(): Promise<boolean> {
    while (this.rest.length === 0) {
      const next = await this.source.next()
      if (next.done) return true
      this.rest = next.value
    }
    return false
  }

  /** 后面的不要了。文件和网络连接要这样才会关掉。 */
  async close(): Promise<void> {
    await this.source.return?.()
  }
}

async function readManifest(reader: Reader, publicKey: KeyObject): Promise<Manifest> {
  const start = await reader.take(MARK.length + 4)
  if (start.toString('latin1', 0, MARK.length) !== MARK) throw new BadPackageError('这个文件不是 Plume 的升级包')
  const length = start.readUInt32LE(MARK.length)
  if (length > MAX_MANIFEST_BYTES) throw incomplete()
  const manifest = await reader.take(length)
  const signature = await reader.take(SIGNATURE_BYTES)
  if (!verify(null, Buffer.concat([start, manifest]), publicKey, signature)) {
    throw new BadPackageError('升级包的签名不对，不能安装')
  }
  return JSON.parse(manifest.toString()) as Manifest
}

/** 原样往下传，每过一块报一次大小。走完以后核对摘要。 */
async function* checked(chunks: Chunks, sha256: string, onChunk: (size: number) => void): AsyncGenerator<Uint8Array> {
  const hash = createHash('sha256')
  for await (const chunk of chunks) {
    hash.update(chunk)
    onChunk(chunk.length)
    yield chunk
  }
  if (hash.digest('hex') !== sha256) throw new BadPackageError('升级包里的安装包和清单对不上，不能安装')
}

async function drain(chunks: Chunks): Promise<void> {
  for await (const chunk of chunks) void chunk
}

/** 只看清单和签名，不核对里面的安装包。 */
export async function peekPackage(file: string, publicKey: KeyObject): Promise<Manifest> {
  const reader = new Reader(createReadStream(file))
  try {
    return await readManifest(reader, publicKey)
  } finally {
    await reader.close()
  }
}

/** 从头到尾核对一遍。 */
export async function checkPackage(file: string, publicKey: KeyObject): Promise<Manifest> {
  const reader = new Reader(createReadStream(file))
  try {
    const manifest = await readManifest(reader, publicKey)
    for (const { size, sha256 } of manifest.installers) await drain(checked(reader.stream(size), sha256, () => {}))
    if (!(await reader.isAtEnd())) throw new BadPackageError('升级包后面多出了内容，不能安装')
    return manifest
  } finally {
    await reader.close()
  }
}

/** 取出给 target 用的安装包，存到 file。source 是整个升级包，从头开始读，读到需要的地方就停。 */
export async function extractInstaller(
  source: Chunks,
  publicKey: KeyObject,
  target: string,
  file: string,
  onProgress: (done: number) => void = () => {},
): Promise<Manifest> {
  const reader = new Reader(source)
  try {
    const manifest = await readManifest(reader, publicKey)
    const index = manifest.installers.findIndex((installer) => installer.target === target)
    const installer = manifest.installers[index]
    if (!installer) throw new BadPackageError('升级包里没有适合这台电脑的安装包')

    const needed = manifest.installers.slice(0, index + 1)
    const total = needed.reduce((sum, { size }) => sum + size, 0)
    let read = 0
    const count = (size: number) => onProgress((read += size) / total)
    for (const { size, sha256 } of needed.slice(0, -1)) await drain(checked(reader.stream(size), sha256, count))
    await pipeline(checked(reader.stream(installer.size), installer.sha256, count), createWriteStream(file))
    return manifest
  } catch (error) {
    await rm(file, { force: true })
    throw error
  } finally {
    await reader.close()
  }
}

/** 把几个安装包打成一个升级包。 */
export async function buildPackage(
  version: string,
  installers: { target: string; shell: string; file: string }[],
  privateKey: KeyObject,
  file: string,
): Promise<Manifest> {
  const manifest: Manifest = { version, installers: [] }
  for (const { target, shell, file: path } of installers) {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
    manifest.installers.push({ target, shell, size: (await stat(path)).size, sha256: hash.digest('hex') })
  }
  const text = Buffer.from(JSON.stringify(manifest))
  const start = Buffer.alloc(MARK.length + 4)
  start.write(MARK, 'latin1')
  start.writeUInt32LE(text.length, MARK.length)
  const head = Buffer.concat([start, text])
  await pipeline(async function* () {
    yield head
    yield sign(null, head, privateKey)
    for (const { file: path } of installers) yield* createReadStream(path)
  }, createWriteStream(file))
  return manifest
}

/** a 比 b 新时大于 0。1.10.0 比 1.9.0 新。 */
export const compareVersions = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })
