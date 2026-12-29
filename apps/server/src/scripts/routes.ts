import { api, idSchema, paths } from '@juben/contract'
import type { Script as ScriptView } from '@juben/contract'
import {
  buildOutline,
  createScriptDoc,
  DEFAULT_TARGET_SECONDS,
  FORMAT_VERSION,
  importMarkdown,
  newId,
  readScriptDoc,
} from '@juben/script'
import type { JSONContent } from '@juben/script'
import * as Y from 'yjs'
import { withSha256 } from '../db/content.ts'
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount, requireRole } from '../http.ts'
import type { App } from '../http.ts'
import { requireProject } from '../projects/routes.ts'
import type { Services } from '../services.ts'
import { isBlank, versionRow } from '../versions/versions.ts'
import { buildWorkbook } from './excel.ts'

const ok = { ok: true } as const

const toView = (script: Script & { updatedBy: User }): ScriptView => ({
  id: script.id,
  projectId: script.projectId,
  title: script.title,
  status: script.status,
  defaultTarget: script.defaultTarget,
  segmentCount: script.segmentCount,
  shotCount: script.shotCount,
  totalTenths: script.totalTenths,
  updatedAt: script.updatedAt.toISOString(),
  updatedBy: script.updatedBy.name,
})

/** 剧本和它所在的项目都不在回收站里。 */
export const liveScript = { deletedAt: null, project: { deletedAt: null } }
const withEditor = { updatedBy: true }

export async function requireScript(db: Pick<Db, 'script'>, id: string) {
  const script = await db.script.findFirst({ where: { id, ...liveScript }, include: withEditor })
  if (!script) throw notFound('剧本')
  return script
}

/** 已批准的都锁着。 */
export const lockedError = (action: string) => new ApiError('conflict', `已批准的剧本要先退回草稿才能${action}`)

/** 去掉原来的编号，写入时会重新生成。复制出来的镜是新的镜。 */
const withoutIds = (node: JSONContent): JSONContent => ({
  ...node,
  ...(node.attrs ? { attrs: { ...node.attrs, ...('id' in node.attrs ? { id: null } : {}) } } : {}),
  ...(node.content ? { content: node.content.map(withoutIds) } : {}),
})

export function scriptRoutes(app: App, { db, collab }: Services): void {
  async function create(
    user: User,
    input: { projectId: string; title: string; defaultTarget: number; doc: JSONContent; versionName?: string },
  ): Promise<ScriptView> {
    const ydoc = createScriptDoc(input.doc)
    const doc = readScriptDoc(ydoc)
    const { segmentCount, shotCount, totalTenths } = buildOutline(doc, input.defaultTarget)
    const id = newId()
    const now = new Date()
    const creating = db.script.create({
      data: {
        id,
        projectId: input.projectId,
        title: input.title,
        defaultTarget: input.defaultTarget,
        createdById: user.id,
        createdAt: now,
        updatedById: user.id,
        updatedAt: now,
        segmentCount,
        shotCount,
        totalTenths,
        content: {
          create: { ...withSha256(Y.encodeStateAsUpdate(ydoc)), format: FORMAT_VERSION, savedAt: now },
        },
      },
      include: withEditor,
    })
    if (!input.versionName || isBlank(doc)) return toView(await creating)
    const first = versionRow({ scriptId: id, kind: 'auto', name: input.versionName, doc, userId: user.id, at: now })
    const [script] = await db.$transaction([creating, db.version.create({ data: first })])
    return toView(script)
  }

  mount(app, api.scripts, async ({ params }) => {
    await requireProject(db, params.id)
    const scripts = await db.script.findMany({
      where: { projectId: params.id, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      include: withEditor,
    })
    return scripts.map(toView)
  })

  mount(app, api.script, async ({ params }) => toView(await requireScript(db, params.id)))

  mount(app, api.createScript, async ({ body, session }) => {
    await requireProject(db, body.projectId)
    if (body.markdown === undefined) {
      const doc = { type: 'doc', content: [{ type: 'paragraph' }] }
      return create(session.user, { ...body, defaultTarget: DEFAULT_TARGET_SECONDS, doc })
    }
    const { defaultTarget, doc } = importMarkdown(body.markdown)
    return create(session.user, { ...body, defaultTarget, doc, versionName: '导入时的内容' })
  })

  mount(app, api.updateScript, async ({ params, body, session }) => {
    await requireScript(db, params.id)
    if (body.projectId) await requireProject(db, body.projectId)
    // 状态和修改一起写：正好有人在批准时，也不会改到已批准的。
    const { count } = await db.script.updateMany({
      where: { id: params.id, status: { not: 'approved' } },
      data: { ...body, updatedAt: new Date(), updatedById: session.user.id },
    })
    if (count === 0) throw lockedError('修改')
    await collab.refresh()
    return toView(await requireScript(db, params.id))
  })

  mount(app, api.copyScript, async ({ params, session }) => {
    const source = await requireScript(db, params.id)
    const doc = withoutIds(readScriptDoc(await collab.read(source.id)).toJSON() as JSONContent)
    return create(session.user, {
      projectId: source.projectId,
      title: `${source.title} 副本`,
      defaultTarget: source.defaultTarget,
      doc,
      versionName: '复制时的内容',
    })
  })

  mount(app, api.trashScript, async ({ params: { id } }) => {
    await requireScript(db, id)
    const data = { deletedAt: new Date() }
    const { count } = await db.script.updateMany({ where: { id, status: { not: 'approved' } }, data })
    if (count === 0) {
      const canOpen = await collab.read(id).then(
        () => true,
        () => false,
      )
      if (canOpen) throw lockedError('删除')
      // 内容坏了的打不开，没法先退回草稿。
      await db.script.updateMany({ where: { id }, data })
    }
    await collab.refresh()
    return ok
  })

  mount(app, api.trash, async () => {
    const [projects, scripts] = await Promise.all([
      db.project.findMany({ where: { deletedAt: { not: null } } }),
      // 随项目一起删的剧本不单独列，恢复项目时一起回来。
      db.script.findMany({
        where: { deletedAt: { not: null }, project: { deletedAt: null } },
        include: { project: true },
      }),
    ])
    return [
      ...projects.map((p) => ({
        type: 'project' as const,
        id: p.id,
        name: p.name,
        from: null,
        deletedAt: p.deletedAt!.toISOString(),
      })),
      ...scripts.map((s) => ({
        type: 'script' as const,
        id: s.id,
        name: s.title,
        from: s.project.name,
        deletedAt: s.deletedAt!.toISOString(),
      })),
    ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
  })

  mount(app, api.restore, async ({ body }) => {
    const where = { id: body.id, deletedAt: { not: null } }
    const restored =
      body.type === 'project'
        ? await db.project.updateMany({ where, data: { deletedAt: null } })
        : await db.script.updateMany({ where, data: { deletedAt: null } })
    if (restored.count === 0) throw notFound(body.type === 'project' ? '项目' : '剧本')
    return ok
  })

  mount(app, api.purge, async ({ body }) => {
    const where = { id: body.id, deletedAt: { not: null } }
    const purged =
      body.type === 'project' ? await db.project.deleteMany({ where }) : await db.script.deleteMany({ where })
    if (purged.count === 0) throw notFound(body.type === 'project' ? '项目' : '剧本')
    return ok
  })

  app.get(paths.excel(':id'), async (c) => {
    requireRole(c.get('session'), 'viewer')
    const id = idSchema.safeParse(c.req.param('id'))
    if (!id.success) throw notFound('剧本')
    const script = await requireScript(db, id.data)
    const outline = buildOutline(readScriptDoc(await collab.read(script.id)), script.defaultTarget)
    const workbook = await buildWorkbook(script.title, outline)
    return c.body(new Uint8Array(workbook), 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${script.title}.xlsx`)}`,
    })
  })
}
