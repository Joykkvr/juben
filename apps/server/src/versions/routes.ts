import { api } from '@juben/contract'
import { newId, scriptSchema } from '@juben/script'
import { notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { liveScript, lockedError, requireScript } from '../scripts/routes.ts'
import type { Services } from '../services.ts'
import { addVersion } from './versions.ts'

const ok = { ok: true } as const

export function versionRoutes(app: App, { db, collab }: Services): void {
  async function requireVersion(id: string) {
    const version = await db.version.findFirst({ where: { id, script: liveScript }, include: { script: true } })
    if (!version) throw notFound('版本')
    return { ...version, doc: JSON.parse(version.content) as { type: 'doc' } }
  }

  mount(app, api.history, async ({ params }) => {
    await requireScript(db, params.id)
    const [versions, events] = await Promise.all([
      db.version.findMany({
        where: { scriptId: params.id },
        omit: { content: true },
        include: { createdBy: true },
      }),
      db.scriptEvent.findMany({ where: { scriptId: params.id }, include: { user: true } }),
    ])
    const items = [
      ...events.flatMap(({ id, action, user, createdAt, versionId }) =>
        action === 'approve'
          ? []
          : { type: 'event' as const, id, action, by: user.name, at: createdAt.toISOString(), version: versionId },
      ),
      ...versions.map(({ id, kind, name, createdBy, createdAt }) => {
        return { type: 'version' as const, id, kind, name, by: createdBy.name, at: createdAt.toISOString() }
      }),
    ]
    return items.sort((a, b) => b.at.localeCompare(a.at))
  })

  mount(app, api.version, async ({ params }) => ({ doc: (await requireVersion(params.id)).doc }))

  mount(app, api.saveVersion, async ({ params, body, session }) => {
    const { id: scriptId } = await requireScript(db, params.id)
    const doc = await collab.snapshot(scriptId)
    await addVersion(db, { scriptId, kind: 'manual', name: body.name, doc, userId: session.user.id })
    collab.announce(scriptId, { t: 'history' })
    return ok
  })

  mount(app, api.restoreVersion, async ({ params, session }) => {
    const { id: versionId, scriptId, script, doc } = await requireVersion(params.id)
    if (script.status === 'approved') throw lockedError('恢复旧版本')
    const { user } = session
    await collab.restore(scriptId, user, { id: versionId, doc: scriptSchema.nodeFromJSON(doc) })
    try {
      await db.scriptEvent.create({
        data: { id: newId(), scriptId, action: 'restore', userId: user.id, versionId, createdAt: new Date() },
      })
    } catch (error) {
      // 内容已经换好，每个人都看到了，不能再说没有恢复成。
      console.error(`[恢复 ${scriptId}]`, error)
    }
    collab.announce(scriptId, { t: 'history' })
    return ok
  })
}
