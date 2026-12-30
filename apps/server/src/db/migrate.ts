import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import { addSha256 } from './content.ts'
import { DamagedDataError, isIntact } from './damaged.ts'
import { moveFirstProvider } from './providers.ts'

/** 数据库是用更新的版本写的，旧版应用打开会弄坏它。 */
export class DatabaseTooNewError extends Error {
  constructor(unknownMigrations: string[]) {
    super(`这份数据是用更新的版本创建的，请安装新版应用（多出的迁移：${unknownMigrations.join('、')}）`)
  }
}

/** 有的迁移光靠 SQL 做不完，执行完那个文件接着做这一步。 */
const FINISH: Record<string, (db: Database.Database) => void> = {
  '0004_content_sha256': addSha256,
  '0008_providers': moveFirstProvider,
}

const BACKUP_PREFIX = '升级前 '
const KEPT_BACKUPS = 3

/** 执行 migration 之前存一份完整的副本，只留最近几份。没升成又再试时，换掉上次那份，不多占一份的位置。 */
function backUp(db: Database.Database, directory: string, migration: string): void {
  mkdirSync(directory, { recursive: true })
  const file = join(directory, `${BACKUP_PREFIX}${migration}.db`)
  rmSync(file, { force: true })
  db.prepare('VACUUM INTO ?').run(file)
  const kept = readdirSync(directory).filter((name) => name.startsWith(BACKUP_PREFIX))
  for (const name of kept.sort().slice(0, -KEPT_BACKUPS)) rmSync(join(directory, name))
}

/**
 * 按名字顺序执行还没执行过的迁移文件。用户电脑上没有 Prisma 命令行，所以由主机自己执行。
 * 所有待执行的迁移放在同一个事务里：任何一步失败就整体撤回，数据库保持原样。动手之前先存一份副本。
 */
export function migrate(file: string, directory: string, backups: string): string[] {
  const available = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, 'migration.sql')))
    .map((entry) => entry.name)
    .sort()
  const db = new Database(file)
  try {
    db.pragma('journal_mode = WAL')
    db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
    const applied = db.prepare<[], string>('SELECT name FROM _migrations').pluck().all()
    const unknown = applied.filter((name) => !available.includes(name))
    if (unknown.length > 0) throw new DatabaseTooNewError(unknown)

    const pending = available.filter((name) => !applied.includes(name))
    if (!pending[0]) return []
    if (applied.length > 0) {
      // 已经坏了的不改，免得坏得更多。
      if (!isIntact(db)) throw new DamagedDataError(dirname(file))
      backUp(db, backups, pending[0])
    }
    // SQLite 改表结构要重建整张表，期间外键会暂时对不上，所以先关掉，提交前再统一检查。
    db.pragma('foreign_keys = OFF')
    db.transaction(() => {
      for (const name of pending) {
        db.exec(readFileSync(join(directory, name, 'migration.sql'), 'utf8'))
        FINISH[name]?.(db)
        db.prepare('INSERT INTO _migrations VALUES (?, ?)').run(name, new Date().toISOString())
      }
      const broken = db.pragma('foreign_key_check') as unknown[]
      if (broken.length > 0) throw new Error(`升级后有 ${broken.length} 处数据对不上，已撤回`)
    })()
    return pending
  } finally {
    db.close()
  }
}
