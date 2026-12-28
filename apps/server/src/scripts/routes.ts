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
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount, requireRole } from '../http.ts'
import type { App } from '../http.ts'
import { requireProject } from '../projects/routes.ts'
import type { Services } from '../services.ts'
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

const live = { deletedAt: null, project: { deletedAt: null } }
const withEditor = { updatedBy: true }

async function requireScript(db: Db, id: string) {
  const script = await db.script.findFirst({ where: { id, ...live }, include: withEditor })
  if (!script) throw notFound('剧本')
  return script
}

function assertDraft(script: Script, action: string): void {
  if (script.status === 'approved') throw new ApiError('conflict', `已批准的剧本要先退回草稿才能${action}`)
}

/** 去掉原来的编号，写入时会重新生成。复制出来的镜是新的镜。 */
const withoutIds = (node: JSONContent): JSONContent => ({
  ...node,
  ...(node.attrs ? { attrs: { ...node.attrs, ...('id' in node.attrs ? { id: null } : {}) } } : {}),
  ...(node.content ? { content: node.content.map(withoutIds) } : {}),
})

export function scriptRoutes(app: App, { db }: Services): void {
  /** 剧本现在的内容。 */
  async function read(scriptId: string): Promise<Y.Doc> {
    const { state } = await db.scriptDoc.findUniqueOrThrow({ where: { scriptId } })
    const ydoc = new Y.Doc()
    Y.applyUpdate(ydoc, state)
    return ydoc
  }

  async function create(
    user: User,
    input: { projectId: string; title: string; defaultTarget: number; doc: JSONContent },
  ): Promise<ScriptView> {
    const ydoc = createScriptDoc(input.doc)
    const { segmentCount, shotCount, totalTenths } = buildOutline(readScriptDoc(ydoc), input.defaultTarget)
    const now = new Date()
    const script = await db.script.create({
      data: {
        id: newId(),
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
          create: { state: new Uint8Array(Y.encodeStateAsUpdate(ydoc)), format: FORMAT_VERSION, savedAt: now },
        },
      },
      include: withEditor,
    })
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
    const imported =
      body.markdown === undefined
        ? { defaultTarget: DEFAULT_TARGET_SECONDS, doc: { type: 'doc', content: [{ type: 'paragraph' }] } }
        : importMarkdown(body.markdown)
    return create(session.user, { ...body, defaultTarget: imported.defaultTarget, doc: imported.doc })
  })

  mount(app, api.updateScript, async ({ params, body, session }) => {
    const current = await requireScript(db, params.id)
    assertDraft(current, '修改')
    if (body.projectId) await requireProject(db, body.projectId)
    const script = await db.script.update({
      where: { id: params.id },
      data: { ...body, updatedAt: new Date(), updatedById: session.user.id },
      include: withEditor,
    })
    return toView(script)
  })

  mount(app, api.copyScript, async ({ params, session }) => {
    const source = await requireScript(db, params.id)
    const doc = withoutIds(readScriptDoc(await read(source.id)).toJSON() as JSONContent)
    return create(session.user, {
      projectId: source.projectId,
      title: `${source.title} 副本`,
      defaultTarget: source.defaultTarget,
      doc,
    })
  })

  mount(app, api.trashScript, async ({ params }) => {
    assertDraft(await requireScript(db, params.id), '删除')
    await db.script.update({ where: { id: params.id }, data: { deletedAt: new Date() } })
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
    const outline = buildOutline(readScriptDoc(await read(script.id)), script.defaultTarget)
    const workbook = await buildWorkbook(script.title, outline)
    return c.body(new Uint8Array(workbook), 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${script.title}.xlsx`)}`,
    })
  })
}
