import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { databaseFile, findBackups, imageFile, infoFile, putAt, restoreBackup } from '../src/backup.ts'
import type { BackupInfo } from '../src/backup.ts'

let root: string
let from: string
let to: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'plume-backup-'))
  from = join(root, '备份')
  to = join(root, '新主机')
  for (const directory of [from, to]) mkdirSync(directory)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const database = randomBytes(300_000)

/** 造一份做完的备份。 */
function backUp(name: string, at: string, info: Partial<BackupInfo> = {}): void {
  const packed = gzipSync(database)
  writeFileSync(join(from, databaseFile(name)), packed)
  const all = { at, version: '0.4.0', hostId: 'h', teamName: '青禾', scripts: 2, sha256: sha256(packed), ...info }
  writeFileSync(join(from, infoFile(name)), JSON.stringify(all))
}

function addImage(bytes = randomBytes(2000)): { id: string; bytes: Buffer } {
  const id = sha256(bytes)
  mkdirSync(dirname(join(from, imageFile(id))), { recursive: true })
  writeFileSync(join(from, imageFile(id)), bytes)
  writeFileSync(join(from, imageFile(id, true)), `${id} 的缩略图`)
  return { id, bytes }
}

const everything = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(({ name }) => name)
    .sort()

it('列出做完的备份，新的在前；没做完的、不是备份的都不算', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  backUp('乙', '2026-12-30T19:00:00.000Z')
  backUp('丙', '2026-12-29T19:00:00.000Z')
  // 说明文件最后才写，只有数据库的是没做完的。
  writeFileSync(join(from, databaseFile('半截')), '')
  writeFileSync(join(from, infoFile('只有说明')), readFileSync(join(from, infoFile('甲'))))
  for (const text of ['{ 没写完', '{}', 'null']) {
    backUp(text, '')
    writeFileSync(join(from, infoFile(text)), text)
  }
  writeFileSync(join(from, '合同.docx'), '')

  const found = await findBackups(from)
  expect(found.map(({ name }) => name)).toEqual(['乙', '丙', '甲'])
  expect(found[0]).toMatchObject({ at: '2026-12-30T19:00:00.000Z', teamName: '青禾', scripts: 2 })
  expect(await findBackups(join(root, '没有这个文件夹'))).toEqual([])
})

it('恢复出来的数据库和图片一个字节都不差，不留下别的', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  const images = [addImage(), addImage()]
  // Mac 和 NAS 会往文件夹里放自己的东西。
  mkdirSync(join(from, 'images/@eaDir'))
  writeFileSync(join(from, 'images/@eaDir/说明'), '')
  writeFileSync(join(from, 'images/.DS_Store'), '')
  const [backup] = await findBackups(from)
  const progress: number[] = []
  expect(await restoreBackup(from, backup!, to, (done) => progress.push(done))).toEqual({ damagedImages: 0 })

  expect(readFileSync(join(to, 'plume.db')).equals(database)).toBe(true)
  for (const { id, bytes } of images) {
    expect(readFileSync(join(to, imageFile(id))).equals(bytes)).toBe(true)
    expect(readFileSync(join(to, imageFile(id, true)), 'utf8')).toBe(`${id} 的缩略图`)
  }
  expect(everything(to)).toEqual(['plume.db', ...images.flatMap(({ id }) => [id, `${id}.thumb`])].sort())
  expect(readdirSync(to).sort()).toEqual(['images', 'plume.db'])
  expect(progress).toEqual([...progress].sort((a, b) => a - b))
  expect(progress.at(-1)).toBe(1)
})

it('没有图片的也能恢复', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  await restoreBackup(from, (await findBackups(from))[0]!, to)
  expect(readFileSync(join(to, 'plume.db')).equals(database)).toBe(true)
})

it('数据库坏了时说明，什么都不留下；换一天的还能恢复', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  backUp('乙', '2026-12-29T19:00:00.000Z')
  backUp('丙', '2026-12-30T19:00:00.000Z')
  addImage()
  // 一份中间坏了一个字节，一份只剩一半。
  const packed = readFileSync(join(from, databaseFile('丙')))
  packed[1000]! ^= 1
  writeFileSync(join(from, databaseFile('丙')), packed)
  writeFileSync(join(from, databaseFile('乙')), packed.subarray(0, 1000))
  const [third, second, first] = await findBackups(from)
  for (const damaged of [third, second]) {
    await expect(restoreBackup(from, damaged!, to)).rejects.toThrow('这份备份损坏了')
    expect(readdirSync(to)).toEqual([])
  }
  await restoreBackup(from, first!, to)
  expect(readFileSync(join(to, 'plume.db')).equals(database)).toBe(true)
})

// Windows 上杀毒软件占着刚写好的文件时，改名会说没有权限。这里用一个不让写的文件夹造出同样的错误。
it.skipIf(process.platform === 'win32')('放到位时文件正被占着，等它放开再放；别的错误马上说', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  const { id, bytes } = addImage()
  const folder = dirname(join(to, imageFile(id)))
  mkdirSync(folder, { recursive: true })
  chmodSync(folder, 0o555)
  setTimeout(() => chmodSync(folder, 0o755), 400)
  await restoreBackup(from, (await findBackups(from))[0]!, to)
  expect(readFileSync(join(to, imageFile(id))).equals(bytes)).toBe(true)

  const start = performance.now()
  await expect(putAt(join(from, '没有这个文件'), join(to, '甲'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(performance.now() - start).toBeLessThan(100)
})

it('坏掉的图片不要，说有几张，别的照样恢复', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  const [good, changed, unreadable] = [addImage(), addImage(), addImage()]
  writeFileSync(join(from, imageFile(changed.id)), '坏了')
  rmSync(join(from, imageFile(unreadable.id)))
  mkdirSync(join(from, imageFile(unreadable.id)))
  expect(await restoreBackup(from, (await findBackups(from))[0]!, to)).toEqual({ damagedImages: 2 })
  expect(existsSync(join(to, imageFile(good.id)))).toBe(true)
  for (const { id } of [changed, unreadable]) expect(existsSync(join(to, imageFile(id)))).toBe(false)
})

it('已经有剧本的文件夹不碰；上次恢复到一半留下的会清掉', async () => {
  backUp('甲', '2026-12-28T19:00:00.000Z')
  const [backup] = await findBackups(from)
  writeFileSync(join(to, 'plume.db'), '原来的')
  await expect(restoreBackup(from, backup!, to)).rejects.toThrow('已经有剧本了')
  expect(readFileSync(join(to, 'plume.db'), 'utf8')).toBe('原来的')

  rmSync(join(to, 'plume.db'))
  mkdirSync(join(to, '.restoring/images/ab'), { recursive: true })
  writeFileSync(join(to, '.restoring/images/ab/半截'), '')
  // 有几张图片已经换到位了，旁边还有别的图片。
  const [moved, left] = [addImage(), addImage()]
  mkdirSync(dirname(join(to, imageFile(moved.id))), { recursive: true })
  writeFileSync(join(to, imageFile(moved.id)), moved.bytes)
  writeFileSync(join(to, 'images/全家福.jpg'), '')
  await restoreBackup(from, backup!, to)
  const files = [moved, left].flatMap(({ id }) => [id, `${id}.thumb`])
  expect(everything(to)).toEqual([...files, 'plume.db', '全家福.jpg'].sort())
})
