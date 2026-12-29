import Database from 'better-sqlite3'

/** 数据库文件本身坏了，不是程序写错了。 */
export const isDamaged = (error: unknown): boolean =>
  /^SQLITE_(CORRUPT|NOTADB)/.test(String((error as { code?: unknown }).code))

/** 不自动修复，原来的文件留着，请人从备份恢复。 */
export class DamagedDataError extends Error {
  constructor(directory: string) {
    super(`剧本数据损坏了，打不开。原来的文件没有动，还在 ${directory}。请从备份恢复。`)
  }
}

/** 仔细检查一遍有没有坏的地方。写了 table 就只看这一张表和它的索引。坏得厉害时会直接抛出错误。 */
export const isIntact = (db: Database.Database, table?: string): boolean =>
  db.pragma(table ? `integrity_check(${table})` : 'integrity_check', { simple: true }) === 'ok'

/**
 * 这几张表坏了一处，就没有人进得来，或者找不到剧本。
 * 正文、版本、评论坏了一处，别的还能用，所以不在里面。那些等备份时全部检查，再告诉管理员。
 */
const ESSENTIAL_TABLES = ['settings', 'users', 'devices', 'projects', 'scripts']

/** 主机打开它以后能不能用。 */
export function isUsable(file: string): boolean {
  const db = new Database(file, { readonly: true })
  try {
    return ESSENTIAL_TABLES.every((table) => isIntact(db, table))
  } finally {
    db.close()
  }
}
