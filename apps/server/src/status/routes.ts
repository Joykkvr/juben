import { statfs } from 'node:fs/promises'
import { api } from '@juben/contract'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { lanUrls } from '../members/addresses.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

export function statusRoutes(app: App, { db, collab, visitors, backups, dataDir, port }: Services): void {
  mount(app, api.hostStatus, async () => {
    const { opened } = collab
    const writers = [...opened.values()].flatMap(({ userIds }) => userIds)
    const [users, scripts, last, disk] = await Promise.all([
      db.user.findMany({
        where: {
          disabledAt: null,
          OR: [{ id: { in: writers } }, { devices: { some: { id: { in: visitors.present }, revokedAt: null } } }],
        },
        orderBy: { createdAt: 'asc' },
      }),
      db.script.findMany({ where: { id: { in: [...opened.keys()] } }, orderBy: { createdAt: 'asc' } }),
      db.script.findFirst({ orderBy: { updatedAt: 'desc' } }),
      statfs(dataDir),
    ])
    const live = scripts.map(({ id, title }) => ({ id, title, ...opened.get(id)! }))
    return {
      addresses: lanUrls(port()),
      online: users.map(({ id, name, color }) => ({
        id,
        name,
        color,
        scripts: live.filter(({ userIds }) => userIds.includes(id)).map(({ title }) => title),
      })),
      lastSave: last && { at: last.updatedAt.toISOString(), title: last.title },
      unsaved: live.flatMap(({ id, title, failure }) => (failure ? [{ id, title, reason: failure }] : [])),
      disk: { directory: dataDir, freeBytes: disk.bavail * disk.bsize, totalBytes: disk.blocks * disk.bsize },
      backup: backups.state,
    }
  })

  mount(app, api.backUp, () => {
    backups.now()
    return Promise.resolve(ok)
  })
}
