import type { Server } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { healthSchema, paths } from '@juben/contract'
import { newId } from '@juben/script'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { AssetStore, assetRoutes } from './assets.ts'
import { authRoutes } from './auth/routes.ts'
import { Collab } from './collab/collab.ts'
import { commentRoutes } from './comments/routes.ts'
import { openDatabase } from './db/open.ts'
import { guard, handleErrors } from './http.ts'
import type { Env } from './http.ts'
import { memberRoutes } from './members/routes.ts'
import { projectRoutes } from './projects/routes.ts'
import { reviewRoutes } from './scripts/review.ts'
import { scriptRoutes } from './scripts/routes.ts'
import { readSetting, SETTINGS, writeSetting } from './services.ts'
import type { Services } from './services.ts'
import { versionRoutes } from './versions/routes.ts'

export interface ServerOptions {
  dataDir: string
  /** 0 表示随便挑一个空闲端口，测试用。 */
  port: number
  hostname?: string
  ownerKey: string
  version: string
  /** 有改动以后隔多久自动存一个版本，测试时调短。 */
  versionEveryMs?: number | undefined
  /** 页面文件所在的文件夹，开发时可以不填。 */
  webDir?: string
}

const CONTENT_POLICY = [
  "default-src 'self'",
  "img-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "frame-ancestors 'none'",
].join('; ')

export async function startServer(options: ServerOptions) {
  const database = await openDatabase(options.dataDir)
  const { db } = database
  const collab = new Collab(db, options.version, options.versionEveryMs)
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
    app.use(async (c, next) => {
      await next()
      c.header('Content-Security-Policy', CONTENT_POLICY)
      c.header('Referrer-Policy', 'same-origin')
      c.header('X-Content-Type-Options', 'nosniff')
    })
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
    reviewRoutes(app, services)
    commentRoutes(app, services)
    versionRoutes(app, services)
    assetRoutes(app, services)
    app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))

    if (options.webDir && existsSync(join(options.webDir, 'index.html'))) {
      const root = resolve(options.webDir)
      const cache = (value: string) => (_path: string, c: Context) => c.header('Cache-Control', value)
      // 这些文件的名字里带内容摘要，内容变了名字就变，可以一直缓存。找不到就是 404，不能拿页面顶替。
      app.use('/assets/*', serveStatic({ root, onFound: cache('public, max-age=31536000, immutable') }))
      app.get('/assets/*', (c) => c.notFound())
      // 其他文件每次都要问主机有没有变，主机升级后刷新就是新版。
      app.use(serveStatic({ root, onFound: cache('no-cache') }))
      // 其他地址都交给页面自己处理。
      app.get('*', async (c) =>
        c.html(await readFile(join(root, 'index.html'), 'utf8'), 200, { 'Cache-Control': 'no-cache' }),
      )
    }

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
