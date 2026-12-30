import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { api } from '@juben/contract'
import { UPGRADE_PACKAGE_PATH } from '@juben/shell'
import type { Session } from '../auth/session.ts'
import { notFound } from '../errors.ts'
import { mount, requireRole } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

export function upgradeRoutes(app: App, { upgrades }: Services): void {
  const stateFor = ({ user }: Session) => ({
    ...upgrades.state,
    news: user.role === 'admin' ? upgrades.news : null,
  })
  mount(app, api.upgrade, ({ session }) => Promise.resolve(stateFor(session)))

  mount(app, api.checkUpgrade, async ({ session }) => {
    await upgrades.check()
    return stateFor(session)
  })

  mount(app, api.installUpgrade, ({ session }) => {
    upgrades.install()
    return Promise.resolve(stateFor(session))
  })

  // 更新包有两百多 MB，边收边写进硬盘，不经过内存。
  app.post(UPGRADE_PACKAGE_PATH, async (c) => {
    requireRole(c.get('session'), 'admin')
    await upgrades.receive(c.req.raw.body as ReadableStream<Uint8Array> | null)
    return c.json(ok)
  })

  app.get(UPGRADE_PACKAGE_PATH, async (c) => {
    requireRole(c.get('session'), 'viewer')
    const { file } = upgrades
    if (!file) throw notFound('更新包')
    const { size } = await stat(file)
    return new Response(Readable.toWeb(createReadStream(file)) as BodyInit, {
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
    })
  })
}
