import { api } from '@juben/contract'
import type { Project } from '@juben/contract'
import { newId } from '@juben/script'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

export async function requireProject(db: Db, id: string) {
  const project = await db.project.findFirst({ where: { id, deletedAt: null } })
  if (!project) throw notFound('项目')
  return project
}

export function projectRoutes(app: App, { db, collab }: Services): void {
  mount(app, api.projects, async () => {
    const projects = await db.project.findMany({
      where: { deletedAt: null },
      include: { scripts: { where: { deletedAt: null }, select: { updatedAt: true } } },
    })
    return projects
      .map((project): Project => {
        const latest = Math.max(project.createdAt.getTime(), ...project.scripts.map((s) => s.updatedAt.getTime()))
        return {
          id: project.id,
          name: project.name,
          scriptCount: project.scripts.length,
          updatedAt: new Date(latest).toISOString(),
        }
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  })

  mount(app, api.createProject, async ({ body, session }) => {
    const createdAt = new Date()
    const project = await db.project.create({
      data: { id: newId(), name: body.name, createdById: session.user.id, createdAt },
    })
    return { id: project.id, name: project.name, scriptCount: 0, updatedAt: createdAt.toISOString() }
  })

  mount(app, api.renameProject, async ({ params, body }) => {
    await requireProject(db, params.id)
    await db.project.update({ where: { id: params.id }, data: { name: body.name } })
    return ok
  })

  mount(app, api.trashProject, async ({ params }) => {
    await requireProject(db, params.id)
    const approved = await db.script.count({
      where: { projectId: params.id, deletedAt: null, status: 'approved' },
    })
    if (approved > 0) throw new ApiError('conflict', `里面有 ${approved} 份已批准的剧本，要先退回草稿才能删除`)
    await db.project.update({ where: { id: params.id }, data: { deletedAt: new Date() } })
    await collab.refresh()
    return ok
  })
}
