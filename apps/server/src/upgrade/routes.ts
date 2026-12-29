import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { api } from '@juben/contract'
import { UPGRADE_PACKAGE_PATH } from '@juben/shell'
import { notFound } from '../errors.ts'
import { mount, requireRole } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

export function upgradeRoutes(app: App, { upgrades }: Services): void {
  mount(app, api.upgrade, () => Promise.resolve(upgrades.state))

  mount(app, api.installUpgrade, () => {
    upgrades.install()
    return Promise.resolve(upgrades.state)
  })

  // 升级包有两百多 MB，边收边写进硬盘，不经过内存。
  app.post(UPGRADE_PACKAGE_PATH, async (c) => {
    requireRole(c.get('session'), 'admin')
    await upgrades.receive(c.req.raw.body as ReadableStream<Uint8Array> | null)
    return c.json(ok)
  })

  app.get(UPGRADE_PACKAGE_PATH, async (c) => {
    requireRole(c.get('session'), 'viewer')
    const { file } = upgrades
    if (!file) throw notFound('升级包')
    const { size } = await stat(file)
    return new Response(Readable.toWeb(createReadStream(file)) as BodyInit, {
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
    })
  })
}
