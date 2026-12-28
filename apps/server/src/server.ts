import type { Server } from 'node:http'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { healthSchema, paths } from '@juben/contract'
import { newId } from '@juben/script'
import { Hono } from 'hono'
import { AssetStore, assetRoutes } from './assets.ts'
import { authRoutes } from './auth/routes.ts'
import { Collab } from './collab/collab.ts'
import { openDatabase } from './db/open.ts'
import { guard, handleErrors } from './http.ts'
import type { Env } from './http.ts'
import { memberRoutes } from './members/routes.ts'
import { projectRoutes } from './projects/routes.ts'
import { scriptRoutes } from './scripts/routes.ts'
import { readSetting, SETTINGS, writeSetting } from './services.ts'
import type { Services } from './services.ts'

export interface ServerOptions {
  dataDir: string
  /** 0 表示随便挑一个空闲端口，测试用。 */
  port: number
  hostname?: string
  ownerKey: string
  version: string
}

export async function startServer(options: ServerOptions) {
  const database = await openDatabase(options.dataDir)
  const { db } = database
  const collab = new Collab(db, options.version)
  try {
    const hostId = (await readSetting(db, SETTINGS.hostId)) ?? newId()
    await writeSetting(db, SETTINGS.hostId, hostId)

    let port = options.port
    const services: Services = {
      db,
      collab,
      assets: new AssetStore(join(options.dataDir, 'images')),
      ownerKey: options.ownerKey,
      hostId,
      version: options.version,
      port: () => port,
    }

    const app = new Hono<Env>()
    handleErrors(app)
    app.get(paths.health, async (c) =>
      c.json(
        healthSchema.parse({ hostId, teamName: await readSetting(db, SETTINGS.teamName), version: options.version }),
      ),
    )
    guard(app, db)
    authRoutes(app, services)
    memberRoutes(app, services)
    projectRoutes(app, services)
    scriptRoutes(app, services)
    assetRoutes(app, services)
    app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))

    const server = await new Promise<Server>((done, fail) => {
      const listening = serve({ fetch: app.fetch, port, hostname: options.hostname ?? '0.0.0.0' }, (info) => {
        port = info.port
        done(listening)
      }) as Server
      listening.once('error', fail)
    })
    collab.attach(server)

    return {
      port,
      hostId,
      async close() {
        await collab.close()
        await new Promise((done) => {
          server.close(done)
          server.closeAllConnections()
        })
        await database.close()
      },
    }
  } catch (error) {
    await collab.close()
    await database.close()
    throw error
  }
}
