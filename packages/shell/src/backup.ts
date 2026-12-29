import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { createGunzip } from 'node:zlib'
import { DATABASE_FILE } from './index.ts'

/**
 * 备份是一个普通文件夹：
 *
 *   2026-12-29 03.00.00.db.gz   压缩过的整个数据库
 *   2026-12-29 03.00.00.json    说明。最后才写，有它才算做完
 *   images/ab/ab12…             图片，放法和数据文件夹里一样，所有日子共用
 *
 * 不用 Plume 也能恢复：把数据库解压、改名成 plume.db，和 images 放进同一个空文件夹。
 */
export const databaseFile = (name: string) => `${name}.db.gz`
export const infoFile = (name: string) => `${name}.json`
/** 图片在数据文件夹和备份文件夹里的位置。文件名就是内容的 SHA-256。 */
export const imageFile = (id: string, isThumbnail = false) =>
  join('images', id.slice(0, 2), isThumbnail ? `${id}.thumb` : id)

/** 没有选过位置时，备份放在数据文件夹里的这个地方。 */
export const NEARBY_BACKUPS = 'backups'

/** 恢复时先放在这里，全部好了才换到位。中途断掉的话，那个文件夹看起来还是空的，可以再选它。 */
const WORKING = '.restoring'

export interface BackupInfo {
  at: string
  /** 是哪一版 Plume 做的。 */
  version: string
  hostId: string
  teamName: string
  /** 有几份剧本，不算回收站里的。 */
  scripts: number
  /** 压缩过的数据库的摘要。 */
  sha256: string
}

export interface Backup extends BackupInfo {
  /** 文件名，不带后缀。 */
  name: string
}

/** 备份或恢复没有做成，message 可以直接给用户看。 */
export class BackupError extends Error {}
const damaged = () => new BackupError('这份备份损坏了，请换一天的。')

export const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

const isInfo = (value: Partial<BackupInfo> | null): value is BackupInfo =>
  typeof value?.sha256 === 'string' && typeof value.at === 'string' && !Number.isNaN(Date.parse(value.at))

const namesIn = (directory: string): Promise<string[]> =>
  readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })

/**
 * 改名放到位。Windows 上刚写好的文件，杀毒软件可能还占着，这时会说没有权限，等它放开就好。
 * 一共等五秒多，和 rm 的 maxRetries: 10、retryDelay: 100 一样。
 */
export async function putAt(from: string, to: string): Promise<void> {
  for (let times = 1; ; times++) {
    try {
      return await rename(from, to)
    } catch (error) {
      const isHeld = /^(EPERM|EACCES|EBUSY)$/.test(String((error as NodeJS.ErrnoException).code))
      if (!isHeld || times > 10) throw error
      await wait(times * 100)
    }
  }
}

/** 文件夹里做完的备份，新的在前。 */
export async function findBackups(directory: string): Promise<Backup[]> {
  const all = await namesIn(directory)
  const found: Backup[] = []
  // 一个一个读。Node 读写文件的线程一共只有几条，NAS 突然没有反应时，同时读几个就全占住了，主机别的读写也跟着卡住。
  for (const file of all) {
    if (!file.endsWith(infoFile(''))) continue
    const name = file.slice(0, -infoFile('').length)
    if (!all.includes(databaseFile(name))) continue
    const info = await readFile(join(directory, file), 'utf8')
      .then((text) => JSON.parse(text) as Partial<BackupInfo> | null)
      .catch(() => null)
    if (isInfo(info)) found.push({ ...info, name })
  }
  return found.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/** 备份里的全部图片。Mac 和 NAS 会往文件夹里放自己的东西，那些不算。 */
async function findImages(directory: string): Promise<{ id: string; isThumbnail: boolean }[]> {
  const folders = (await namesIn(join(directory, 'images'))).filter((name) => /^[0-9a-f]{2}$/.test(name))
  const files = await Promise.all(folders.map((folder) => readdir(join(directory, 'images', folder))))
  return files
    .flat()
    .filter((name) => /^[0-9a-f]{64}(\.thumb)?$/.test(name))
    .map((name) => ({ id: name.slice(0, 64), isThumbnail: name.length > 64 }))
}

/** 解压数据库，边读边算摘要。 */
async function unpack(packed: string, sha256: string, file: string): Promise<void> {
  const hash = createHash('sha256')
  const hashed = async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      hash.update(chunk)
      yield chunk
    }
  }
  try {
    await pipeline(createReadStream(packed), hashed, createGunzip(), createWriteStream(file, { flush: true }))
  } catch (error) {
    throw String((error as NodeJS.ErrnoException).code).startsWith('Z_') ? damaged() : error
  }
  if (hash.digest('hex') !== sha256) throw damaged()
}

/**
 * 把一份备份恢复到 to，它必须还没有剧本。返回有几张图片坏了没有恢复。
 * 一张图片坏了不妨碍别的：真的要用备份时，能救回来多少是多少。
 */
export async function restoreBackup(
  from: string,
  { name, sha256 }: Backup,
  to: string,
  onProgress: (done: number) => void = () => {},
): Promise<{ damagedImages: number }> {
  if (existsSync(join(to, DATABASE_FILE))) throw new BackupError('这里已经有剧本了，不能盖掉。请换一个空文件夹。')
  const working = join(to, WORKING)
  await rm(working, { recursive: true, force: true })
  await mkdir(working, { recursive: true })
  try {
    const images = await findImages(from)
    const restored: string[] = []
    let damagedImages = 0
    await unpack(join(from, databaseFile(name)), sha256, join(working, DATABASE_FILE))
    for (const [index, { id, isThumbnail }] of images.entries()) {
      onProgress((index + 1) / (images.length + 1))
      const file = imageFile(id, isThumbnail)
      const bytes = await readFile(join(from, file)).catch(async () => {
        // 整个文件夹都读不了，是硬盘或 NAS 断开了，不能当成图片坏了。
        await readdir(from)
        return null
      })
      if (bytes && (isThumbnail || sha256Of(bytes) === id)) {
        await mkdir(dirname(join(working, file)), { recursive: true })
        await writeFile(join(working, file), bytes, { flush: true })
        restored.push(file)
      } else if (!isThumbnail) damagedImages++
    }
    for (const file of restored) {
      await mkdir(dirname(join(to, file)), { recursive: true })
      await putAt(join(working, file), join(to, file))
    }
    // 数据库最后放，有它才算恢复好了。
    await putAt(join(working, DATABASE_FILE), join(to, DATABASE_FILE))
    onProgress(1)
    return { damagedImages }
  } finally {
    // Windows 上刚写好的文件，杀毒软件可能还占着。
    await rm(working, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}
