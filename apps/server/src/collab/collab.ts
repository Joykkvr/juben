import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { Hocuspocus } from '@hocuspocus/server'
import type { Connection, Document } from '@hocuspocus/server'
import { BEAT_INTERVAL_MS, canEditScript, documentName, paths, scriptIdOf } from '@juben/contract'
import type { ServerMessage } from '@juben/contract'
import { buildOutline, FORMAT_VERSION, readScriptDoc, repairIds } from '@juben/script'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import * as Y from 'yjs'
import { isSameOrigin, sessionFrom } from '../auth/session.ts'
import type { Session } from '../auth/session.ts'
import type { Db } from '../db/open.ts'
import { notFound } from '../errors.ts'

/** 停手 1 秒后保存；一直在写时，最长 3 秒保存一次。 */
const SAVE_DELAY_MS = 1_000
const SAVE_MAX_DELAY_MS = 3_000
const RETRY_DELAY_MS = 10_000
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024
/** 连续这么多次心跳都没有回应，就断开这个连接。 */
const MAX_SILENT_BEATS = 5

interface ConnectionContext {
  userId: string
  deviceId: string
  /** 页面比主机旧，而且剧本格式已经变了，只能读。 */
  outdated: boolean
}

interface Tracking {
  rev: number
  /** 这一轮改动有没有通知过「未保存」。 */
  announced: boolean
  savedAt: Date
  editorId: string | null
}

const tell = (connection: Connection, message: ServerMessage): void => connection.sendStateless(JSON.stringify(message))

const originUser = (origin: unknown): string | null => {
  const from = origin as { connection?: { context?: ConnectionContext }; context?: ConnectionContext } | null
  return from?.connection?.context?.userId ?? from?.context?.userId ?? null
}

export class Collab {
  private readonly db: Db
  private readonly version: string
  private readonly hocuspocus: Hocuspocus<ConnectionContext>
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  private readonly open = new Map<WebSocket, Session & { silentBeats: number }>()
  private readonly tracking = new WeakMap<Document, Tracking>()
  private readonly beat = setInterval(() => this.heartbeat(), BEAT_INTERVAL_MS)
  private retryTimer: NodeJS.Timeout | undefined

  constructor(db: Db, version: string) {
    this.db = db
    this.version = version
    this.hocuspocus = new Hocuspocus<ConnectionContext>({
      quiet: true,
      debounce: SAVE_DELAY_MS,
      maxDebounce: SAVE_MAX_DELAY_MS,
      onAuthenticate: async ({ documentName: name, context }) => this.assertReadable(name, context),
      onLoadDocument: async ({ documentName: name, document }) => {
        const { state, savedAt } = await this.stored(scriptIdOf(name)!)
        Y.applyUpdate(document, state)
        this.track(document, savedAt)
      },
      connected: async ({ connection }) => this.welcome(connection),
      onStoreDocument: async ({ document, documentName: name }) => this.save(scriptIdOf(name)!, document),
    })
  }

  /** 协作和网页共用一个端口，浏览器请求升级成长连接时转到这里。 */
  attach(server: Server): void {
    server.on('upgrade', (request, socket, head) => {
      socket.on('error', () => socket.destroy())
      this.upgrade(request, socket, head).catch((error: unknown) => {
        console.error('[协作连接]', error)
        socket.destroy()
      })
    })
  }

  private async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://host')
    const reject = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`)
    if (url.pathname !== paths.collab) return void reject('404 Not Found')
    if (!isSameOrigin(request.headers.origin, request.headers.host)) return void reject('403 Forbidden')
    const session = await sessionFrom(this.db, request.headers.cookie)
    if (!session) return void reject('401 Unauthorized')

    this.sockets.handleUpgrade(request, socket, head, (ws) => {
      const outdated = !(Number(url.searchParams.get('format')) >= FORMAT_VERSION)
      const context: ConnectionContext = { userId: session.user.id, deviceId: session.deviceId, outdated }
      const client = this.hocuspocus.handleConnection(ws, new Request(url), context)
      const entry = { ...session, silentBeats: 0 }
      this.open.set(ws, entry)
      ws.on('pong', () => (entry.silentBeats = 0))
      ws.on('message', (data: Buffer) => client.handleMessage(new Uint8Array(data)))
      ws.on('close', (code, reason) => {
        this.open.delete(ws)
        client.handleClose({ code, reason: reason.toString() })
      })
      ws.on('error', () => ws.terminate())
    })
  }

  /** 打不开时抛出带 reason 的错误，页面据此显示「已删除」或「读取失败」。 */
  private async assertReadable(name: string, { userId }: ConnectionContext): Promise<void> {
    const scriptId = scriptIdOf(name)
    if (!scriptId || !(await this.visibleTo(userId, scriptId))) {
      throw Object.assign(new Error('剧本不存在'), { reason: 'gone' })
    }
    if (this.hocuspocus.documents.has(name)) return
    try {
      Y.applyUpdate(new Y.Doc(), (await this.stored(scriptId)).state)
    } catch (error) {
      console.error(`[读取剧本 ${scriptId}]`, error)
      throw Object.assign(new Error('读取失败'), { reason: 'broken' })
    }
  }

  private async visibleTo(userId: string, scriptId: string) {
    const [user, script] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId } }),
      this.db.script.findFirst({ where: { id: scriptId, deletedAt: null, project: { deletedAt: null } } }),
    ])
    return user && !user.disabledAt && script ? { user, script } : null
  }

  private async stored(scriptId: string) {
    const row = await this.db.scriptDoc.findUnique({ where: { scriptId } })
    if (!row) throw notFound('剧本')
    return row
  }

  /** 重新判断这个连接能不能写，并把剧本的最新情况告诉页面。 */
  private async refreshConnection(connection: Connection): Promise<void> {
    const { userId, outdated } = connection.context as ConnectionContext
    const visible = await this.visibleTo(userId, scriptIdOf(connection.document.name)!)
    const canEdit = visible !== null && !outdated && canEditScript(visible.user.role, visible.script.status)
    connection.readOnly = !canEdit
    if (!visible) return tell(connection, { t: 'gone' })
    const { title, defaultTarget } = visible.script
    tell(connection, { t: 'state', canEdit, title, defaultTarget, version: this.version, format: FORMAT_VERSION })
  }

  private async welcome(connection: Connection): Promise<void> {
    await this.refreshConnection(connection)
    const { rev, announced, savedAt } = this.tracking.get(connection.document)!
    tell(connection, announced ? { t: 'dirty', rev } : { t: 'saved', rev, at: savedAt.toISOString() })
  }

  private track(document: Document, savedAt: Date): void {
    const tracking: Tracking = { rev: 0, announced: false, savedAt, editorId: null }
    this.tracking.set(document, tracking)
    document.on('update', (_update: Uint8Array, origin: unknown) => {
      tracking.rev += 1
      tracking.editorId = originUser(origin) ?? tracking.editorId
      if (tracking.announced) return
      tracking.announced = true
      this.send(document, { t: 'dirty', rev: tracking.rev })
    })
  }

  private async save(scriptId: string, document: Document): Promise<void> {
    repairIds(document)
    const tracking = this.tracking.get(document)!
    const { rev, editorId } = tracking
    // 下面到 await 之前都是同步的：快照正好包含第 rev 次为止的改动。
    const state = new Uint8Array(Y.encodeStateAsUpdate(document))
    const { segmentCount, shotCount, totalTenths } = buildOutline(readScriptDoc(document), 0)
    const savedAt = new Date()
    tracking.announced = false
    try {
      // 用 updateMany：剧本恰好被彻底删除时，不会报错反复重试。
      await this.db.$transaction([
        this.db.scriptDoc.updateMany({ where: { scriptId }, data: { state, format: FORMAT_VERSION, savedAt } }),
        this.db.script.updateMany({
          where: { id: scriptId },
          data: {
            segmentCount,
            shotCount,
            totalTenths,
            updatedAt: savedAt,
            ...(editorId ? { updatedById: editorId } : {}),
          },
        }),
      ])
      tracking.savedAt = savedAt
      this.send(document, { t: 'saved', rev, at: savedAt.toISOString() })
    } catch (error) {
      tracking.announced = true
      const reason = String((error as Error).message).includes('SQLITE_FULL') ? '主机硬盘写满了' : '写入主机硬盘失败'
      this.send(document, { t: 'save-failed', reason })
      // 已经在等重试就不重新计时，不然一份剧本不停地改、不停地失败，别的剧本就一直等不到重试。
      this.retryTimer ??= setTimeout(() => this.retryFailedSaves(), RETRY_DELAY_MS)
      throw error
    }
  }

  /** 协作库自带的重试只管已经没人开着的剧本，还有人开着的也要重试，所以自己来。 */
  private retryFailedSaves(): void {
    this.retryTimer = undefined
    for (const [name, payload] of this.hocuspocus.failedStores) {
      const document = this.hocuspocus.documents.get(name)
      if (document) void this.hocuspocus.storeDocumentHooks(document, { ...payload, document }, true)
    }
  }

  /** 让页面知道主机还在，同时清掉已经断了却没有通知的连接。 */
  private heartbeat(): void {
    for (const document of this.hocuspocus.documents.values()) this.send(document, { t: 'beat' })
    for (const [ws, session] of this.open) {
      if (session.silentBeats >= MAX_SILENT_BEATS) ws.terminate()
      session.silentBeats += 1
      ws.ping()
    }
  }

  private send(document: Document, message: ServerMessage): void {
    document.broadcastStateless(JSON.stringify(message))
  }

  /** 剧本现在的内容：有人开着就用内存里的，否则读数据库。 */
  async read(scriptId: string): Promise<Y.Doc> {
    const live = this.hocuspocus.documents.get(documentName(scriptId))
    const copy = new Y.Doc()
    Y.applyUpdate(copy, live ? Y.encodeStateAsUpdate(live) : (await this.stored(scriptId)).state)
    return copy
  }

  /**
   * 身份、剧本名、状态或删除有变化后调用，正开着剧本的人立即生效。
   * 不能靠断开连接来实现：主机断开单个剧本的连接后，页面不会自动重新登录。
   */
  async refresh(): Promise<void> {
    for (const document of this.hocuspocus.documents.values()) {
      await Promise.all(document.getConnections().map((connection) => this.refreshConnection(connection)))
    }
  }

  /** 停用成员或让某台电脑退出时，断开它的全部连接。 */
  signOut(matches: (session: Session) => boolean): void {
    for (const [ws, session] of this.open) if (matches(session)) ws.close(1008, 'signed out')
  }

  /** 先把没存的都存好，再断开。 */
  async close(): Promise<void> {
    clearInterval(this.beat)
    clearTimeout(this.retryTimer)
    await this.hocuspocus.destroy()
    for (const ws of this.open.keys()) ws.terminate()
    this.sockets.close()
  }
}
