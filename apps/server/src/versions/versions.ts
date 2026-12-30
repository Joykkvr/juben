import type { VersionKind } from '@juben/contract'
import { FORMAT_VERSION, newId } from '@juben/script'
import type { PMNode } from '@juben/script'
import type { Db } from '../db/open.ts'

/** 自动存的和恢复前存的留这么多天，手动存的和批准时存的一直留。 */
const KEEP_DAYS = 90
const DAY_MS = 86_400_000

const newestFirst = { orderBy: { createdAt: 'desc' } } as const

export interface NewVersion {
  /** 用同一个编号再存一次，就换掉之前存的。 */
  id?: string | undefined
  scriptId: string
  kind: VersionKind
  name?: string | undefined
  doc: PMNode
  userId: string
  at?: Date | undefined
}

/** 要和别的内容一起写进数据库时，用它取出要写的这一行。 */
export const versionRow = ({ id = newId(), scriptId, kind, name = '', doc, userId, at = new Date() }: NewVersion) => ({
  id,
  scriptId,
  kind,
  name: name || null,
  content: JSON.stringify(doc),
  format: FORMAT_VERSION,
  createdById: userId,
  createdAt: at,
})

/** 顺便清理过期的。keep 是正要恢复到的那个，过期了也先留着。 */
export async function addVersion(db: Db, version: NewVersion, keep?: string): Promise<void> {
  const row = versionRow(version)
  await db.version.upsert({ where: { id: row.id }, create: row, update: row })
  await removeExpired(db, version.scriptId, keep)
}

/** 过期的里面最新的那个留着，它是到期那一刻的样子：隔了很久再来改，还能找回改之前的内容。 */
async function removeExpired(db: Db, scriptId: string, keep = ''): Promise<void> {
  const expired = { lt: new Date(Date.now() - KEEP_DAYS * DAY_MS) }
  const last = await db.version.findFirst({
    where: { scriptId, createdAt: expired },
    select: { createdAt: true },
    ...newestFirst,
  })
  if (!last) return
  await db.version.deleteMany({
    where: {
      scriptId,
      kind: { in: ['auto', 'before_restore'] },
      createdAt: { lt: last.createdAt },
      id: { not: keep },
    },
  })
}

export const latestVersion = (db: Db, scriptId: string) => db.version.findFirst({ where: { scriptId }, ...newestFirst })

/**
 * 最近的一个版本内容一样，又是自动存的、没有名字时，返回它的编号。
 * 用这个编号再存，就是给它补上名字，不会多出一个一样的。
 */
export async function unnamedTwin(db: Db, scriptId: string, doc: PMNode): Promise<string | undefined> {
  const last = await latestVersion(db, scriptId)
  const isTwin = last?.kind === 'auto' && last.name === null && last.content === JSON.stringify(doc)
  return isTwin ? last.id : undefined
}

/** 什么都还没写。 */
export const isBlank = (doc: PMNode): boolean =>
  !doc.textContent.trim() && doc.children.every(({ type }) => type.name === 'paragraph')

/**
 * 自动存一个版本，返回有没有存。空白的、和最近的版本一样的、刚恢复到旧版本还没再改的，都不用存。
 * userId 为空时算最后修改的人。at 是补存以前的内容时，那份内容写进硬盘的时间：在那以后存过版本，就不用补了。
 */
export async function addAutoVersion(
  db: Db,
  { scriptId, doc, userId, at }: Pick<NewVersion, 'scriptId' | 'doc' | 'at'> & { userId: string | null },
): Promise<boolean> {
  if (isBlank(doc)) return false
  const content = JSON.stringify(doc)
  const script = await db.script.findUnique({
    where: { id: scriptId },
    select: {
      updatedById: true,
      versions: { select: { content: true, createdAt: true }, take: 1, ...newestFirst },
      events: {
        where: { action: 'restore' },
        select: { version: { select: { content: true } } },
        take: 1,
        ...newestFirst,
      },
    },
  })
  if (!script) return false
  const [last] = script.versions
  if (last && (last.content === content || (at && last.createdAt >= at))) return false
  if (script.events[0]?.version?.content === content) return false
  await addVersion(db, { scriptId, kind: 'auto', doc, userId: userId ?? script.updatedById, at })
  return true
}
