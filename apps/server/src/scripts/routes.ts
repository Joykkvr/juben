import { api, idSchema, paths } from '@juben/contract'
import type { AiState, Script as ScriptView } from '@juben/contract'
import { buildOutline, DEFAULT_TARGET_SECONDS, importMarkdown, partsOf, readScriptDoc, textOf } from '@juben/script'
import type { JSONContent } from '@juben/script'
import { aiFor } from '../collab/collab.ts'
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount, requireRole } from '../http.ts'
import type { App } from '../http.ts'
import { requireProject } from '../projects/routes.ts'
import type { Services } from '../services.ts'
import { createScript, withEditor, withoutIds } from './create.ts'
import type { NewScript } from './create.ts'
import { buildWorkbook } from './excel.ts'

const ok = { ok: true } as const

/** 还没有镜头，也没有批准。AI 没写成的，可以接着用这一份再写。 */
export const lacksShots = ({ shotCount, status }: Pick<Script, 'shotCount' | 'status'>): boolean =>
  shotCount === 0 && status !== 'approved'

type Row = Script & { updatedBy: User }
const toView = (script: Row, ai: AiState): ScriptView => ({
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
  // 有人接着写了，或者批准了，就不用再提 AI 没写成。
  ai: ai.state === 'failed' && !lacksShots(script) ? 'idle' : ai.state,
})

/** 剧本和它所在的项目都不在回收站里。 */
export const liveScript = { deletedAt: null, project: { deletedAt: null } }

export async function requireScript(db: Pick<Db, 'script'>, id: string) {
  const script = await db.script.findFirst({ where: { id, ...liveScript }, include: withEditor })
  if (!script) throw notFound('剧本')
  return script
}

/** 已批准的都锁着。 */
export const lockedError = (action: string) => new ApiError('conflict', `已批准的剧本要先退回草稿才能${action}`)

export function scriptRoutes(app: App, { db, collab }: Services): void {
  /** 给这个人看的。先叫它，再读数据库，见 aiNow。 */
  const viewFor = (user: User) => {
    const ai = collab.aiNow()
    return (script: Row) => toView(script, aiFor(user, ai(script.id)))
  }
  const create = async (user: User, input: NewScript) => viewFor(user)(await createScript(db, user, input))

  mount(app, api.scripts, async ({ params, session }) => {
    await requireProject(db, params.id)
    const view = viewFor(session.user)
    const scripts = await db.script.findMany({
      where: { projectId: params.id, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      include: withEditor,
    })
    return scripts.map(view)
  })

  mount(app, api.script, async ({ params, session }) => viewFor(session.user)(await requireScript(db, params.id)))

  mount(app, api.createScript, async ({ body, session }) => {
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
    return viewFor(session.user)(await requireScript(db, params.id))
  })

  mount(app, api.copyScript, async ({ params, session }) => {
    const source = await requireScript(db, params.id)
    const doc = withoutIds(readScriptDoc(await collab.read(source.id)).toJSON() as JSONContent)
    return create(session.user, {
      projectId: source.projectId,
      title: `${source.title} 副本`,
      defaultTarget: source.defaultTarget,
      doc,
      sourceKey: source.sourceKey,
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

  app.get(paths.excel(':id'), async (c) => {
    requireRole(c.get('session'), 'viewer')
    const id = idSchema.safeParse(c.req.param('id'))
    if (!id.success) throw notFound('剧本')
    const script = await requireScript(db, id.data)
    const doc = readScriptDoc(await collab.read(script.id))
    const post = partsOf(doc).post?.map((node) => textOf([node])) ?? []
    const workbook = await buildWorkbook(script.title, buildOutline(doc, script.defaultTarget), post)
    return c.body(new Uint8Array(workbook), 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${script.title}.xlsx`)}`,
    })
  })
}
