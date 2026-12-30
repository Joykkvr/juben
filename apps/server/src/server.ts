import type { KeyObject } from 'node:crypto'
import type { Server } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { healthSchema, paths } from '@juben/contract'
import { newId } from '@juben/script'
import { DATABASE_FILE } from '@juben/shell'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { AgentApps } from './agent/apps.ts'
import { AgentConnection } from './agent/connection.ts'
import { agentRoutes } from './agent/routes.ts'
import { PATIENCE } from './ai/client.ts'
import type { Patience } from './ai/client.ts'
import { Providers } from './ai/providers.ts'
import { aiRoutes } from './ai/routes.ts'
import { AiSettings } from './ai/settings.ts'
import { Writer } from './ai/writer.ts'
import { AssetStore, assetRoutes } from './assets.ts'
import { authRoutes } from './auth/routes.ts'
import { Backups } from './backup/backups.ts'
import { Collab } from './collab/collab.ts'
import { commentRoutes } from './comments/routes.ts'
import { openDatabase } from './db/open.ts'
import { FeishuClient } from './feishu/client.ts'
import { feishuRoutes } from './feishu/routes.ts'
import { FeishuSettings } from './feishu/settings.ts'
import { Topics } from './feishu/topics.ts'
import { guard, handleErrors } from './http.ts'
import type { Env } from './http.ts'
import { memberRoutes } from './members/routes.ts'
import { projectRoutes } from './projects/routes.ts'
import { reviewRoutes } from './scripts/review.ts'
import { scriptRoutes } from './scripts/routes.ts'
import { SecretsFile } from './secrets-file.ts'
import { readSetting, SETTINGS, writeSetting } from './services.ts'
import type { Services } from './services.ts'
import { statusRoutes } from './status/routes.ts'
import { Visitors } from './status/visitors.ts'
import { trashRoutes } from './trash/routes.ts'
import { RELEASE_PATIENCE } from './upgrade/releases.ts'
import type { Fetch, ReleasePatience } from './upgrade/releases.ts'
import { upgradeRoutes } from './upgrade/routes.ts'
import { Upgrades } from './upgrade/upgrades.ts'
import { UsageLog } from './usage/log.ts'
import { usageRoutes } from './usage/routes.ts'
import { versionRoutes } from './versions/routes.ts'
import { workRoutes } from './works/routes.ts'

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
  /** 核对更新包签名用的公钥。 */
  upgradeKey: KeyObject
  /** 请外壳装上这个更新包。主机不是由应用启动的就没有。 */
  install?: ((file: string) => void) | undefined
  /** 去 GitHub 取新版时，几种上网的办法，前面的连不上就用后面的。 */
  ways?: readonly Fetch[] | undefined
  /** 去 GitHub 取新版时各种情况等多久，测试时调短。 */
  releasePatience?: Partial<ReleasePatience> | undefined
  /** 备份到哪个文件夹，没说就放在数据文件夹里。 */
  backupDir?: string | undefined
  /** 隔多久看一次到没到备份的时候，测试时调短。 */
  backupCheckMs?: number | undefined
  /** 调用 AI 时各种情况等多久，测试时调短。 */
  aiPatience?: Partial<Patience> | undefined
  /** 读一次飞书表格最多等多久，测试时调短。 */
  feishuMs?: number | undefined
  /** Codex 这些应用的配置文件在哪个文件夹里。没说就是这台电脑的用户文件夹，测试时换成临时的。 */
  homeDir?: string | undefined
}

/** 页面等主机 15 秒，要赶在那之前说清楚飞书怎么了。 */
const FEISHU_MS = 12_000

/** 更新包有两百多 MB，无线网慢的时候要传很久。Node 默认一个请求最多收 5 分钟。 */
const REQUEST_TIMEOUT_MS = 60 * 60_000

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
  const backups = new Backups({
    db,
    dataDir: options.dataDir,
    version: options.version,
    directory: options.backupDir,
    checkMs: options.backupCheckMs,
  })
  const upgrades = new Upgrades({
    directory: join(options.dataDir, 'updates'),
    database: join(options.dataDir, DATABASE_FILE),
    version: options.version,
    publicKey: options.upgradeKey,
    install: options.install,
    ways: options.ways ?? [],
    patience: { ...RELEASE_PATIENCE, ...options.releasePatience },
  })
  try {
    const hostId = (await readSetting(db, SETTINGS.hostId)) ?? newId()
    await writeSetting(db, SETTINGS.hostId, hostId)

    await upgrades.open()
    await backups.open()

    const patience = { ...PATIENCE, ...options.aiPatience }
    const secrets = new SecretsFile(options.dataDir)
    const providers = new Providers({ db, secrets, patience })
    await providers.open()
    const ai = new AiSettings({ db, providers })
    const usage = new UsageLog(db)
    const writer = new Writer({ db, collab, settings: ai, providers, usage, patience })
    const client = new FeishuClient(options.feishuMs ?? FEISHU_MS)
    const feishu = new FeishuSettings({ db, secrets, client })

    let port = options.port
    const services: Services = {
      db,
      collab,
      assets: new AssetStore(options.dataDir),
      upgrades,
      visitors: new Visitors(),
      backups,
      providers,
      ai,
      usage,
      writer,
      feishu,
      topics: new Topics({ db, collab, settings: feishu, client, ai, writer }),
      agent: new AgentConnection({ db, secrets }),
      agentApps: new AgentApps(options.homeDir ?? homedir()),
      dataDir: options.dataDir,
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
    guard(app, services)
    authRoutes(app, services)
    memberRoutes(app, services)
    projectRoutes(app, services)
    scriptRoutes(app, services)
    reviewRoutes(app, services)
    commentRoutes(app, services)
    versionRoutes(app, services)
    workRoutes(app, services)
    trashRoutes(app, services)
    assetRoutes(app, services)
    upgradeRoutes(app, services)
    statusRoutes(app, services)
    aiRoutes(app, services)
    usageRoutes(app, services)
    feishuRoutes(app, services)
    const agentHandler = agentRoutes(app, services)
    app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))

    if (options.webDir && existsSync(join(options.webDir, 'index.html'))) {
      const root = resolve(options.webDir)
      const cache = (value: string) => (_path: string, c: Context) => c.header('Cache-Control', value)
      // 这些文件的名字里带内容摘要，内容变了名字就变，可以一直缓存。找不到就是 404，不能拿页面顶替。
      app.use('/assets/*', serveStatic({ root, onFound: cache('public, max-age=31536000, immutable') }))
      app.get('/assets/*', (c) => c.notFound())
      // 其他文件每次都要问主机有没有变，主机更新后刷新就是新版。
      app.use(serveStatic({ root, onFound: cache('no-cache') }))
      // 其他地址都交给页面自己处理。
      app.get('*', async (c) =>
        c.html(await readFile(join(root, 'index.html'), 'utf8'), 200, { 'Cache-Control': 'no-cache' }),
      )
    }

    const server = await new Promise<Server>((done, fail) => {
      const address = { port, hostname: options.hostname ?? '0.0.0.0' }
      const serverOptions = { requestTimeout: REQUEST_TIMEOUT_MS }
      const listening = serve({ fetch: app.fetch, ...address, serverOptions }, (info) => {
        port = info.port
        done(listening)
      }) as Server
      listening.once('error', fail)
    })
    collab.attach(server)

    return {
      port,
      hostId,
      installFailed: (reason: string) => upgrades.failed(reason),
      backUpTo: (directory: string) => backups.moveTo(directory),
      /** 有线程卡在没有反应的备份位置上，叫不停。 */
      isStuck: () => backups.isStuck,
      async close() {
        // 先停下 AI 和 Agent：可能正开着剧本往里放，没放完协作那边会一直等。
        await Promise.all([writer.close(), agentHandler.close()])
        await collab.close()
        await Promise.all([backups.close(), upgrades.close()])
        await new Promise((done) => {
          server.close(done)
          server.closeAllConnections()
        })
        await database.close()
      },
    }
  } catch (error) {
    await collab.close()
    await Promise.all([backups.close(), upgrades.close()])
    await database.close()
    throw error
  }
}
