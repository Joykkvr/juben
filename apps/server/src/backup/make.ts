import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { DATABASE_FILE } from '@juben/shell'
import { BackupError, databaseFile, findBackups, imageFile, infoFile, putAt, sha256Of } from '@juben/shell/backup'
import type { Backup, BackupInfo } from '@juben/shell/backup'
import Database from 'better-sqlite3'
import { isAsSaved } from '../db/content.ts'
import { isDamaged, isIntact } from '../db/damaged.ts'
import { SETTINGS } from '../services.ts'

/** 留最近这么多天的。没有备份的日子不算，所以电脑很久没开、时间调错了，也不会一下子全清掉。 */
const KEEP_DAYS = 30
const DAY_MS = 24 * 3600_000
/** 不能因为备份把主机的硬盘占满，让剧本存不进去。至少要剩这么多。 */
const RESERVE_BYTES = 1e9
/** 数行数的时候可能正好有人在写。连着几次都对不上，才是真的有问题。 */
const MAX_COPIES = 3
/** 图片所有日子共用一份，坏了要趁主机上的还在时补上。每天读一部分，这么多天轮一遍，最短的月份也轮得到。 */
const IMAGE_ROUND_DAYS = 28
/** Windows 上刚关掉的文件，杀毒软件可能还占着，多试几次。 */
const CLEAN = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }

export interface BackupJob {
  dataDir: string
  /** 备份到哪个文件夹。 */
  directory: string
  /** 开始的时间。 */
  at: string
  version: string
}

export interface BackupResult {
  isSameDisk: boolean
  /** 有几张图片在主机上找不到或者坏了，所以备份里也没有。 */
  missingImages: number
  /** 哪几份剧本的正文坏了，备份里的也是坏的。 */
  damagedScripts: string[]
}

/** 做备份的线程告诉主机的。 */
export type WorkerMessage = { t: 'progress' } | { t: 'done'; result: BackupResult } | { t: 'failed'; reason: string }

const damaged = () =>
  new BackupError('剧本数据有损坏的地方，这次没有备份，以前的备份都还在。请先导出重要的剧本，再从以前的备份恢复。')

/**
 * 做一份备份。先在本机复制出整个数据库，检查过再压缩、写到备份位置，说明文件最后才写。
 * 中间任何一步出错，这一份都不算，以前的也不动。
 */
export async function makeBackup(job: BackupJob, onProgress: () => void = () => {}): Promise<BackupResult> {
  const { dataDir, directory, at, version } = job
  // 不能自己去建：NAS 没连上的时候，会悄悄写到本机。
  if (!existsSync(directory)) throw new BackupError(`找不到备份位置 ${directory}，那块硬盘或 NAS 可能没有连上。`)
  const isSameDisk = (await stat(dataDir)).dev === (await stat(directory)).dev
  const database = join(dataDir, DATABASE_FILE)
  // 上次做到一半就退出的话，里面还有东西，每次都从头来。
  const workspace = join(dataDir, '.backing-up')
  const copy = join(workspace, DATABASE_FILE)
  await needRoom(dataDir, (await stat(database)).size + RESERVE_BYTES, '主机硬盘')
  try {
    copyDatabase(database, copy)
    onProgress()
    const { images, damagedScripts, ...about } = read(copy, describe)

    const newOnes: Image[] = []
    for (const image of images) {
      if (!(await isKept(directory, image, new Date(at).getDate()))) newOnes.push(image)
      onProgress()
    }
    const bytes = newOnes.reduce((sum, { size }) => sum + size, (await stat(copy)).size)
    await needRoom(directory, bytes + (isSameDisk ? RESERVE_BYTES : 0), '备份位置')

    let missingImages = 0
    for (const { id } of newOnes) {
      const image = await copyImage(dataDir, directory, imageFile(id), id)
      const thumbnail = await copyImage(dataDir, directory, imageFile(id, true))
      if (!image || !thumbnail) missingImages++
      onProgress()
    }

    const name = nameFor(directory, at)
    const sha256 = await pack(copy, join(directory, databaseFile(name)), onProgress)
    const info: BackupInfo = { at, version, ...about, sha256 }
    await writeWhole(join(directory, infoFile(name)), Buffer.from(JSON.stringify(info, null, 2)))
    // 有剧本坏了时先不清理，好的那份可能只在以前的备份里。
    if (damagedScripts.length === 0) {
      // 新的已经做成了，清不掉旧的不要紧，下次还会再清。
      await clear(directory, { ...info, name }).catch((error) => console.error('清理以前的备份时出错：', error))
    }
    return { isSameDisk, missingImages, damagedScripts }
  } finally {
    await rm(workspace, CLEAN)
  }
}

/** 按主机当地的时间起名。另一台主机可能同一秒也备份到这里，那就往后挪一秒，不能盖掉。 */
function nameFor(directory: string, at: string): string {
  for (let time = Date.parse(at); ; time += 1000) {
    const name = new Date(time).toLocaleString('sv').replaceAll(':', '.')
    const file = join(directory, databaseFile(name))
    if (!existsSync(file) && !existsSync(`${file}.part`)) return name
  }
}

async function needRoom(directory: string, bytes: number, where: string): Promise<void> {
  // 有的网络盘说不出还剩多少，那就写了再说。
  const disk = await statfs(directory).catch(() => null)
  const lack = disk?.blocks ? bytes - disk.bavail * disk.bsize : 0
  if (lack > 0) throw new BackupError(`${where}的空间不够，还差 ${Math.ceil(lack / 1e6)} MB。`)
}

function read<T>(file: string, work: (db: Database.Database) => T): T {
  const db = new Database(file, { readonly: true, fileMustExist: true })
  try {
    return work(db)
  } finally {
    db.close()
  }
}

/** 每张表有几行。 */
function countRows(db: Database.Database): Map<string, number> {
  const tables = db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all()
  return new Map(tables.map((table) => [table, db.prepare(`SELECT count(*) FROM "${table}"`).pluck().get() as number]))
}

/** 复制整个数据库，检查过没有问题才返回。大家照常读写，复制出来的是开始那一刻的样子。 */
function copyDatabase(database: string, copy: string): void {
  try {
    read(database, (live) => {
      for (let time = 1; ; time++) {
        rmSync(dirname(copy), CLEAN)
        mkdirSync(dirname(copy))
        const before = countRows(live)
        live.prepare('VACUUM INTO ?').run(copy)
        const after = countRows(live)
        const copied = read(copy, (db) => {
          if (!isIntact(db)) throw damaged()
          return countRows(db)
        })
        // 复制的时候没人写过的话，三个数一样。
        const isWhole = [...copied].every(([table, count]) => {
          const range = [before.get(table)!, after.get(table)!]
          return count >= Math.min(...range) && count <= Math.max(...range)
        })
        if (isWhole && copied.size === before.size) return
        if (time === MAX_COPIES) throw damaged()
      }
    })
  } catch (error) {
    throw isDamaged(error) ? damaged() : error
  }
}

interface Image {
  id: string
  size: number
}

function describe(db: Database.Database) {
  const setting = db.prepare<[string], string>('SELECT value FROM settings WHERE key = ?').pluck()
  // 不算回收站里的。
  const contents = db.prepare<[], { title: string; state: Buffer; sha256: string | null }>(
    `SELECT title, state, sha256 FROM scripts
     JOIN projects ON projects.id = scripts.project_id JOIN script_docs ON script_id = scripts.id
     WHERE scripts.deleted_at IS NULL AND projects.deleted_at IS NULL`,
  )
  let scripts = 0
  const damagedScripts: string[] = []
  for (const content of contents.iterate()) {
    scripts++
    if (!isAsSaved(content)) damagedScripts.push(content.title)
  }
  return {
    hostId: setting.get(SETTINGS.hostId) ?? '',
    teamName: setting.get(SETTINGS.teamName) ?? '',
    scripts,
    damagedScripts,
    images: db.prepare<[], Image>('SELECT id, size FROM assets').all(),
  }
}

/** 备份里已经有这张图片，而且没有坏。大小每次都看，内容轮到它的那天才读出来核对。 */
async function isKept(directory: string, { id, size }: Image, day: number): Promise<boolean> {
  const file = join(directory, imageFile(id))
  const sizeOf = (path: string) => statSync(path, { throwIfNoEntry: false })?.size
  if (sizeOf(file) !== size || !sizeOf(join(directory, imageFile(id, true)))) return false
  const isItsTurn = (parseInt(id.slice(0, 8), 16) - day) % IMAGE_ROUND_DAYS === 0
  return !isItsTurn || (await readFile(file).then(sha256Of, () => null)) === id
}

/** 抄一张图片过去。主机上的找不到或者坏了时返回 false。 */
async function copyImage(from: string, to: string, name: string, sha256?: string): Promise<boolean> {
  const file = join(to, name)
  const bytes = await readFile(join(from, name)).catch(() => null)
  if (!bytes || (sha256 && sha256Of(bytes) !== sha256)) return false
  await mkdir(dirname(file), { recursive: true })
  await writeWhole(file, bytes)
  return true
}

const writeWhole = (file: string, bytes: Uint8Array) =>
  putInPlace(file, async (part) => {
    await writeFile(part, bytes, { flush: true })
    return (await readFile(part)).equals(bytes)
  })

/** 压缩后写到 file，返回它的摘要。 */
async function pack(copy: string, file: string, onProgress: () => void): Promise<string> {
  const written = createHash('sha256')
  const stored = createHash('sha256')
  const hashed = async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      written.update(chunk)
      onProgress()
      yield chunk
    }
  }
  let sha256 = ''
  await putInPlace(file, async (part) => {
    await pipeline(createReadStream(copy), createGzip(), hashed, createWriteStream(part, { flush: true }))
    for await (const chunk of createReadStream(part)) {
      stored.update(chunk as Buffer)
      onProgress()
    }
    sha256 = written.digest('hex')
    return stored.digest('hex') === sha256
  })
  return sha256
}

/** 先写到旁边，重新读一遍核对过才放到位。write 返回核对的结果。 */
async function putInPlace(file: string, write: (part: string) => Promise<boolean>): Promise<void> {
  const part = `${file}.part`
  try {
    if (!(await write(part))) throw new BackupError('写到备份位置的内容读回来不一样，那块硬盘或 NAS 可能有问题。')
    await putAt(part, file)
  } catch (error) {
    // 位置断开了的话也删不掉，留到以后再清。
    await rm(part, { force: true }).catch(() => {})
    throw error
  }
}

/** 我们自己起的名字，和没写完时的。 */
const OURS = /^(\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d)\.(?:db\.gz|json)(?:\.part)?$/

/** 刚做好一份以后，清掉太久以前的，和没做完就断掉的。几台主机可能共用一个文件夹，别人的不动。 */
async function clear(directory: string, latest: Backup): Promise<void> {
  const mine = (await findBackups(directory)).filter(({ hostId }) => hostId === latest.hostId)
  const dayOf = ({ name }: { name: string }) => name.slice(0, 10)
  const kept = [...new Set(mine.map(dayOf))].slice(0, KEEP_DAYS)
  for (const backup of mine) {
    // 电脑的时间可能退到了很早以前，刚做好的看起来反而最旧。
    if (backup.name === latest.name || kept.includes(dayOf(backup))) continue
    // 先删说明，剩下的就不算一份备份了。
    for (const file of [infoFile, databaseFile]) await rm(join(directory, file(backup.name)), { force: true })
  }
  const names = await readdir(directory)
  for (const name of names) {
    const [, base] = OURS.exec(name) ?? []
    if (!base || names.includes(infoFile(base))) continue
    const file = join(directory, name)
    // 刚写的可能是另一台主机正在做的。
    if (Date.parse(latest.at) - (await stat(file)).mtimeMs > DAY_MS) await rm(file, { force: true })
  }
}
