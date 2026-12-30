import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sha256Of } from '@juben/shell/backup'
import Database from 'better-sqlite3'
import { expect, it } from 'vitest'
import { migrate } from '../src/db/migrate.ts'
import { openDatabase } from '../src/db/open.ts'
import { damage, startHost, startTeam, tamper } from './harness.ts'
import { open } from './peer.ts'
import { temporaryDirectory } from './temporary.ts'

const MIGRATIONS = fileURLToPath(new URL('../prisma/migrations', import.meta.url))

/** 复制一份真实的迁移，再加一个新的，模拟应用升级。 */
function withExtraMigration(sql: string): string {
  const directory = join(temporaryDirectory(), 'migrations')
  cpSync(MIGRATIONS, directory, { recursive: true })
  mkdirSync(join(directory, '9999_extra'))
  writeFileSync(join(directory, '9999_extra', 'migration.sql'), sql)
  return directory
}

/** 一个空的数据文件夹。 */
function database() {
  const directory = temporaryDirectory()
  const file = join(directory, 'plume.db')
  const backups = join(directory, 'backups')
  return { file, backups, upgrade: (migrations: string) => migrate(file, migrations, backups) }
}

const tables = (file: string) => {
  const db = new Database(file, { readonly: true })
  const names = db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all()
  db.close()
  return names
}

it('第一次打开建好全部表，再打开不重复执行', () => {
  const { file, upgrade } = database()
  expect(upgrade(MIGRATIONS)).toEqual([
    '0001_init',
    '0002_comments',
    '0003_versions',
    '0004_content_sha256',
    '0005_script_source',
    '0006_works',
    '0007_work_edit_id',
    '0008_providers',
  ])
  expect(tables(file)).toEqual(
    expect.arrayContaining(['users', 'devices', 'invites', 'projects', 'scripts', 'script_docs', 'assets', 'settings']),
  )
  expect(upgrade(MIGRATIONS)).toEqual([])
})

it('升级只执行新增的迁移', () => {
  const { file, upgrade } = database()
  upgrade(MIGRATIONS)
  expect(upgrade(withExtraMigration('CREATE TABLE extra (id TEXT);'))).toEqual(['9999_extra'])
  expect(tables(file)).toContain('extra')
})

it('升级中途失败就整体撤回', () => {
  const { file, upgrade } = database()
  upgrade(MIGRATIONS)
  const broken = withExtraMigration('CREATE TABLE extra (id TEXT); 这不是 SQL;')
  expect(() => upgrade(broken)).toThrow()
  expect(tables(file)).not.toContain('extra')
  expect(upgrade(MIGRATIONS)).toEqual([])
})

it('升级之前存一份副本，能打开；第一次建库不用存', () => {
  const { file, backups, upgrade } = database()
  upgrade(MIGRATIONS)
  upgrade(MIGRATIONS)
  expect(existsSync(backups)).toBe(false)

  const db = new Database(file)
  db.exec("INSERT INTO settings (key, value) VALUES ('team_name', '青禾')")
  db.close()
  // 没升成又再试，不多占一份。
  const broken = withExtraMigration('这不是 SQL;')
  expect(() => upgrade(broken)).toThrow()
  expect(() => upgrade(broken)).toThrow()
  expect(readdirSync(backups)).toEqual(['升级前 9999_extra.db'])
  upgrade(withExtraMigration('DROP TABLE settings;'))

  const copy = new Database(join(backups, '升级前 9999_extra.db'), { readonly: true })
  expect(copy.prepare('SELECT value FROM settings').pluck().get()).toBe('青禾')
  copy.close()
})

it('升级前的副本只留最近 3 份', () => {
  const { backups, upgrade } = database()
  upgrade(MIGRATIONS)
  mkdirSync(backups)
  for (const name of ['升级前 0001_a.db', '升级前 0002_b.db', '升级前 0003_c.db', '别的文件.db'])
    writeFileSync(join(backups, name), '')
  upgrade(withExtraMigration('CREATE TABLE extra (id TEXT);'))
  expect(readdirSync(backups).sort()).toEqual(
    ['别的文件.db', '升级前 0002_b.db', '升级前 0003_c.db', '升级前 9999_extra.db'].sort(),
  )
})

it('已经坏了的不升级，免得坏得更多', async () => {
  const { dataDir, write, close } = await startTeam()
  await write('第一集')
  await close()
  const file = join(dataDir, 'plume.db')
  const damaged = damage(file, 'versions_script_id_created_at_idx')
  await expect(openDatabase(dataDir, withExtraMigration('DROP TABLE comments;'))).rejects.toThrow('请从备份恢复')
  expect(readFileSync(file).equals(damaged)).toBe(true)
})

it('从没有记摘要的旧版升级上来，以前写的也全部补上', async () => {
  const { dataDir, write, close } = await startTeam()
  for (const title of ['第一集', '第二集']) await write(title)
  await close()
  tamper(dataDir, 'ALTER TABLE script_docs DROP COLUMN sha256')
  tamper(dataDir, "DELETE FROM _migrations WHERE name = '0004_content_sha256'")
  await (await openDatabase(dataDir)).close()

  const db = new Database(join(dataDir, 'plume.db'), { readonly: true })
  const rows = db.prepare<[], { state: Buffer; sha256: string }>('SELECT state, sha256 FROM script_docs').all()
  db.close()
  expect(rows).toHaveLength(2)
  for (const { state, sha256 } of rows) expect(sha256).toBe(sha256Of(state))
})

it('数据比应用新时拒绝打开', () => {
  const { upgrade } = database()
  upgrade(withExtraMigration('CREATE TABLE extra (id TEXT);'))
  expect(() => upgrade(MIGRATIONS)).toThrow('请安装新版应用')
})

it.each(['settings', 'users', 'devices_key_hash_key', 'projects', 'scripts_project_id_idx'])(
  '%s 坏了就没有人进得来，或者找不到剧本，启动时说明要从备份恢复',
  async (name) => {
    const { dataDir, write, close } = await startTeam()
    await write('第一集')
    await close()
    const file = join(dataDir, 'plume.db')
    const damaged = damage(file, name)
    await expect(startHost(dataDir)).rejects.toThrow('剧本数据损坏了，打不开')
    expect(readFileSync(file).equals(damaged)).toBe(true)
  },
)

it('只坏了以前的版本时照常启动，剧本还能写', async () => {
  const { dataDir, write, close } = await startTeam()
  const { id } = await write('第一集')
  await close()
  damage(join(dataDir, 'plume.db'), 'versions')
  const { owner, enter } = await startHost(dataDir)
  await enter()
  const peer = await open(owner, id).ready()
  peer.type(0, '门开了。')
  await peer.saved()
})

it('同一份数据不能被两个主机同时使用，关掉之后可以再打开', async () => {
  const directory = temporaryDirectory()
  const first = await openDatabase(directory)
  await expect(openDatabase(directory)).rejects.toThrow('正在被另一个主机程序使用')
  await first.close()
  await (await openDatabase(directory)).close()
})

it('一组写入中途撤回时，同时进行的别的写入还在', async () => {
  const { db, close } = await openDatabase(temporaryDirectory())
  const write = (key: string) => ({ data: { key, value: '' } })
  let started = () => {}
  const isStarted = new Promise<void>((done) => (started = done))
  const failing = db.$transaction(async (tx) => {
    await tx.setting.create(write('这一组的'))
    started()
    await new Promise((done) => setTimeout(done, 100))
    throw new Error('写到一半失败')
  })
  await isStarted
  await Promise.all([expect(failing).rejects.toThrow('写到一半失败'), db.setting.create(write('别人的'))])
  // 几组同时来，也是一组一组地写。
  await Promise.all(['甲', '乙', '丙'].map((key) => db.$transaction([db.setting.create(write(key))])))
  expect((await db.setting.findMany()).map(({ key }) => key)).toEqual(['别人的', '甲', '乙', '丙'])
  await close()
})

it('写入等硬盘确认，外键有效', async () => {
  const { db, close } = await openDatabase(temporaryDirectory())
  const read = async (name: string) => Object.values((await db.$queryRawUnsafe<object[]>(`PRAGMA ${name}`))[0]!)[0]
  expect(await read('journal_mode')).toBe('wal')
  expect(Number(await read('synchronous'))).toBe(2)
  expect(Number(await read('fullfsync'))).toBe(1)
  expect(Number(await read('foreign_keys'))).toBe(1)
  await close()
})
