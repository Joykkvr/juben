import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DATABASE_FILE } from '@juben/shell'
import { NEARBY_BACKUPS } from '@juben/shell/backup'
import Database from 'better-sqlite3'
import { MIGRATIONS_DIR } from '../files.ts'
import { DamagedDataError, isDamaged, isUsable } from './damaged.ts'
import { PrismaClient } from './generated/client.ts'
import { migrate } from './migrate.ts'
import { QueuedSqlite } from './queue.ts'

export type Db = PrismaClient

export class DataInUseError extends Error {
  constructor(directory: string) {
    super(`这份数据正在被另一个主机程序使用：${directory}`)
  }
}

/**
 * 占住数据文件夹，避免两个主机程序同时写同一份数据。
 * 用 SQLite 的文件锁：程序异常退出时由系统自动释放，不会留下失效的锁文件。
 */
function lock(directory: string): Database.Database {
  const db = new Database(join(directory, 'plume.lock'), { timeout: 0 })
  try {
    db.exec('BEGIN EXCLUSIVE')
    return db
  } catch {
    db.close()
    throw new DataInUseError(directory)
  }
}

export async function openDatabase(directory: string, migrations = MIGRATIONS_DIR) {
  mkdirSync(directory, { recursive: true })
  const held = lock(directory)
  try {
    const file = join(directory, DATABASE_FILE)
    migrate(file, migrations, join(directory, NEARBY_BACKUPS))
    if (!isUsable(file)) throw new DamagedDataError(directory)
    const db: Db = new PrismaClient({ adapter: new QueuedSqlite({ url: `file:${file}` }) })
    await db.$connect()
    // WAL 模式下这个组件默认不等硬盘确认，断电可能丢掉刚保存的内容。「已保存」必须是真的写进硬盘。
    await db.$executeRawUnsafe('PRAGMA synchronous = FULL')
    // Mac 上默认只是交给硬盘，硬盘可能还放在缓存里。这一项让它真的写完，别的系统上不起作用。
    await db.$executeRawUnsafe('PRAGMA fullfsync = ON')
    return {
      db,
      async close() {
        await db.$disconnect()
        held.close()
      },
    }
  } catch (error) {
    held.close()
    throw isDamaged(error) ? new DamagedDataError(directory) : error
  }
}
