import { api } from '@juben/contract'
import { notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

const NAMES = { project: '项目', script: '剧本', work: '成品' } as const

/** 回收站：删掉的项目、剧本和成品。 */
export function trashRoutes(app: App, { db }: Services): void {
  const deleted = { deletedAt: { not: null } }

  mount(app, api.trash, async () => {
    const [projects, scripts, works] = await Promise.all([
      db.project.findMany({ where: deleted }),
      // 随项目一起删的剧本不单独列，恢复项目时一起回来。
      db.script.findMany({ where: { ...deleted, project: { deletedAt: null } }, include: { project: true } }),
      db.work.findMany({ where: deleted }),
    ])
    return [
      ...projects.map((p) => ({ type: 'project' as const, id: p.id, name: p.name, from: null, at: p.deletedAt })),
      ...scripts.map((s) => ({
        type: 'script' as const,
        id: s.id,
        name: s.title,
        from: s.project.name,
        at: s.deletedAt,
      })),
      ...works.map((w) => ({ type: 'work' as const, id: w.id, name: w.title, from: null, at: w.deletedAt })),
    ]
      .map(({ at, ...item }) => ({ ...item, deletedAt: at!.toISOString() }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
  })

  mount(app, api.restore, async ({ body: { type, id } }) => {
    const where = { id, ...deleted }
    const restored = await {
      project: () => db.project.updateMany({ where, data: { deletedAt: null } }),
      script: () => db.script.updateMany({ where, data: { deletedAt: null } }),
      work: () => db.work.updateMany({ where, data: { deletedAt: null, deletedById: null } }),
    }[type]()
    if (restored.count === 0) throw notFound(NAMES[type])
    return ok
  })

  mount(app, api.purge, async ({ body: { type, id } }) => {
    const where = { id, ...deleted }
    const purged = await {
      project: () => db.project.deleteMany({ where }),
      script: () => db.script.deleteMany({ where }),
      work: () => db.work.deleteMany({ where }),
    }[type]()
    if (purged.count === 0) throw notFound(NAMES[type])
    return ok
  })
}
