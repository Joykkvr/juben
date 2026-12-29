import { sha256Of } from '@juben/shell/backup'
import type Database from 'better-sqlite3'

/**
 * 正文和它的摘要，要一起存。数据库自己的检查只看结构，正文里坏了一块它看不出来；
 * 有时还照样打得开，只是少了内容，有人接着写就把坏的存成好的了。
 */
export const withSha256 = (state: Uint8Array) => ({ state: new Uint8Array(state), sha256: sha256Of(state) })

/** 0.3.1 和更早的版本存的没有摘要，升级时全部补上。不补的话，批准以后没人再改的剧本坏了，永远不会有人知道。 */
export function addSha256(db: Database.Database): void {
  db.function('sha256_of', (state) => sha256Of(state as Buffer))
  db.exec('UPDATE script_docs SET sha256 = sha256_of(state)')
}

/** 和存的时候一字不差。没有摘要就没法核对，当作没坏。 */
export const isAsSaved = ({ state, sha256 }: { state: Uint8Array; sha256: string | null }): boolean =>
  sha256 === null || sha256Of(state) === sha256
