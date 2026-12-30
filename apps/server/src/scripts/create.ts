import { buildOutline, createScriptDoc, FORMAT_VERSION, newId, readScriptDoc } from '@juben/script'
import type { JSONContent } from '@juben/script'
import * as Y from 'yjs'
import { withSha256 } from '../db/content.ts'
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { requireProject } from '../projects/routes.ts'
import { isBlank, versionRow } from '../versions/versions.ts'

export const withEditor = { updatedBy: true } as const

/** 去掉原来的编号，写入时会重新生成。复制出来的镜是新的镜。 */
export const withoutIds = (node: JSONContent): JSONContent => ({
  ...node,
  ...(node.attrs ? { attrs: { ...node.attrs, ...('id' in node.attrs ? { id: null } : {}) } } : {}),
  ...(node.content ? { content: node.content.map(withoutIds) } : {}),
})

export const MAX_TITLE_LENGTH = 120

/** 名字太长就截短，正好截到半个表情时，那半个也不要。 */
export const shorten = (title: string, length: number): string => title.slice(0, length).replace(/[\uD800-\uDBFF]$/, '')

export interface NewScript {
  projectId: string
  title: string
  defaultTarget: number
  doc: JSONContent
  /** 从飞书的哪一行选题写来的。 */
  sourceKey?: string | null
  /** 有的话，把这时的内容存成第一个版本，用这个名字。 */
  versionName?: string
}

export async function createScript(db: Db, user: User, input: NewScript): Promise<Script & { updatedBy: User }> {
  const ydoc = createScriptDoc(input.doc)
  const doc = readScriptDoc(ydoc)
  const { segmentCount, shotCount, totalTenths } = buildOutline(doc, input.defaultTarget)
  const id = newId()
  const now = new Date()
  const content = { ...withSha256(Y.encodeStateAsUpdate(ydoc)), format: FORMAT_VERSION, savedAt: now }
  return db.$transaction(async (tx) => {
    // 前面要读飞书、排队，等到这里项目可能已经删了。
    await requireProject(tx, input.projectId)
    const script = await tx.script.create({
      data: {
        id,
        projectId: input.projectId,
        title: input.title,
        defaultTarget: input.defaultTarget,
        sourceKey: input.sourceKey ?? null,
        createdById: user.id,
        createdAt: now,
        updatedById: user.id,
        updatedAt: now,
        segmentCount,
        shotCount,
        totalTenths,
        content: { create: content },
      },
      include: withEditor,
    })
    if (input.versionName && !isBlank(doc)) {
      const first = { scriptId: id, kind: 'auto', name: input.versionName, doc, userId: user.id, at: now } as const
      await tx.version.create({ data: versionRow(first) })
    }
    return script
  })
}

const EDITION = /\s*第\s*(\d+)\s*版$/
/** 给「第 N 版」留出位置。 */
const MAX_BASE_LENGTH = MAX_TITLE_LENGTH - 10

/** 去掉名字后面的「第 N 版」。 */
export const withoutEdition = (title: string): string => title.replace(EDITION, '')

/** 同一个故事再写一份的名字：「小熊拆快递」→「小熊拆快递 第 2 版」→「小熊拆快递 第 3 版」。回收站里的也算，免得恢复以后重名。 */
export async function nextEdition(db: Db, { projectId, title }: Script): Promise<string> {
  const base = shorten(withoutEdition(title), MAX_BASE_LENGTH).trimEnd()
  const siblings = await db.script.findMany({ where: { projectId }, select: { title: true } })
  const used = siblings.map((script) =>
    withoutEdition(script.title) === base ? Number(EDITION.exec(script.title)?.[1] ?? 1) : 1,
  )
  return `${base} 第 ${Math.max(1, ...used) + 1} 版`.trimStart()
}
