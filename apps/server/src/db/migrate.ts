import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'

/** 数据库是用更新的版本写的，旧版应用打开会弄坏它。 */
export class DatabaseTooNewError extends Error {
  constructor(unknownMigrations: string[]) {
    super(`这份数据是用更新的版本创建的，请安装新版应用（多出的迁移：${unknownMigrations.join('、')}）`)
  }
}

/**
 * 按名字顺序执行还没执行过的迁移文件。用户电脑上没有 Prisma 命令行，所以由主机自己执行。
 * 所有待执行的迁移放在同一个事务里：任何一步失败就整体撤回，数据库保持原样。
 */
export function migrate(file: string, directory: string): string[] {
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
    // SQLite 改表结构要重建整张表，期间外键会暂时对不上，所以先关掉，提交前再统一检查。
    db.pragma('foreign_keys = OFF')
    db.transaction(() => {
      for (const name of pending) {
        db.exec(readFileSync(join(directory, name, 'migration.sql'), 'utf8'))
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
