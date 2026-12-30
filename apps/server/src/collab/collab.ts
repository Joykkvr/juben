import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { Hocuspocus } from '@hocuspocus/server'
import type { Connection, Document } from '@hocuspocus/server'
import { BEAT_INTERVAL_MS, canEditScript, documentName, paths, scriptIdOf } from '@juben/contract'
import type { AiState, Person, ServerMessage } from '@juben/contract'
import {
  buildOutline,
  FORMAT_VERSION,
  insertStoryboard,
  newId,
  noteRestored,
  readScriptDoc,
  repairScriptDoc,
  rewriteContent,
} from '@juben/script'
import type { PMNode, Storyboard } from '@juben/script'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import * as Y from 'yjs'
import { isSameOrigin, sessionFrom } from '../auth/session.ts'
import type { Session } from '../auth/session.ts'
import { isAsSaved, withSha256 } from '../db/content.ts'
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError, lockedError, notFound } from '../errors.ts'
import { Queue } from '../queue.ts'
import { addAutoVersion, addVersion, latestVersion, unnamedTwin } from '../versions/versions.ts'

/** 停手 1 秒后保存；一直在写时，最长 3 秒保存一次。 */
const SAVE_DELAY_MS = 1_000
const SAVE_MAX_DELAY_MS = 3_000
const RETRY_DELAY_MS = 10_000
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024
/** 连续这么多次心跳都没有回应，就断开这个连接。 */
const MAX_SILENT_BEATS = 5
const VERSION_EVERY_MS = 30 * 60_000
/** 改动之前先存一份。存的时候又有人写了就重存，最多这么多次。 */
const MAX_BACKUPS = 20

interface ConnectionContext {
  userId: string
  deviceId: string
  /** 页面比主机旧，而且剧本格式已经变了，只能读。 */
  outdated: boolean
}

interface Tracking {
  rev: number
  /** 第几次为止的改动已经写进硬盘。 */
  savedRev: number
  /** 正写不进硬盘时，是什么原因。 */
  failure: string | null
  /** 上一个版本以后，第一处改动是什么时候。没再改过为 null。 */
  changedAt: number | null
  /** 这一轮改动有没有通知过「未保存」。 */
  announced: boolean
  savedAt: Date
  editorId: string | null
  /** 已经批准，或者正在批准，谁也不能写。剧本开着时以它为准：数据库里的状态要晚一点才改。 */
  locked: boolean
}

const tell = (connection: Connection, message: ServerMessage): void => connection.sendStateless(JSON.stringify(message))
const tooLate = () => new ApiError('conflict', '剧本已经批准了，AI 写的没有放进去。要用的话，退回草稿再写一次')

/** 给这个人看的。没写成的原因里有接口的原话，只能看的人不用知道。 */
export const aiFor = ({ role }: Pick<User, 'role'>, ai: AiState): AiState =>
  ai.state === 'failed' && role === 'viewer' ? { state: 'idle' } : ai

const originUser = (origin: unknown): string | null => {
  const from = origin as { connection?: { context?: ConnectionContext }; context?: ConnectionContext } | null
  return from?.connection?.context?.userId ?? from?.context?.userId ?? null
}

export class Collab {
  private readonly db: Db
  private readonly version: string
  private readonly versionEveryMs: number
  private readonly hocuspocus: Hocuspocus<ConnectionContext>
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  private readonly open = new Map<WebSocket, Session & { silentBeats: number }>()
  private readonly tracking = new WeakMap<Document, Tracking>()
  /** AI 在写，或者上次没写成的剧本。 */
  private readonly ai = new Map<string, AiState>()
  private readonly beat = setInterval(() => this.heartbeat(), BEAT_INTERVAL_MS)
  private retryTimer: NodeJS.Timeout | undefined
  /** 自动版本一个一个存：主机退出前要等它们存完；有人刚离开又回来，也不会把同样的内容存两次。 */
  private readonly keeping = new Queue()

  constructor(db: Db, version: string, versionEveryMs = VERSION_EVERY_MS) {
    this.db = db
    this.version = version
    this.versionEveryMs = versionEveryMs
    this.hocuspocus = new Hocuspocus<ConnectionContext>({
      quiet: true,
      debounce: SAVE_DELAY_MS,
      maxDebounce: SAVE_MAX_DELAY_MS,
      // 页面登录后面可能紧跟着改动，所以这时就要定好能不能写，不能等到连上以后。
      onAuthenticate: async ({ documentName: name, context, connectionConfig }) => {
        connectionConfig.readOnly = !(await this.admit(name, context))
      },
      onLoadDocument: async ({ documentName: name, document }) => {
        const { state, savedAt, script } = await this.stored(scriptIdOf(name)!)
        Y.applyUpdate(document, state)
        this.track(document, savedAt, script.status === 'approved')
        // 上次断电没来得及存的版本、加版本功能之前写的剧本，趁还没人改先补上。
        await this.keepVersion(document, savedAt)
      },
      // 登录时查好了能写，连接建好之前剧本却批准了：第一条消息处理之前拦下。
      beforeHandleMessage: ({ document, connection }) => {
        if (this.tracking.get(document)!.locked) connection.readOnly = true
        return Promise.resolve()
      },
      connected: async ({ connection }) => this.welcome(connection),
      onDisconnect: async ({ document }) => {
        const isLast = document.getConnections().every(({ readOnly }) => readOnly)
        if (isLast && this.tracking.get(document)!.changedAt !== null) await this.keepVersion(document)
      },
      onStoreDocument: async ({ document, documentName: name }) => this.save(scriptIdOf(name)!, document),
      // 人都走了，但还有没写进硬盘的，就留在内存里等重试，存好以后协作库会再来问。主机退出时没法再等。
      beforeUnloadDocument: ({ document }) => {
        const { rev, savedRev } = this.tracking.get(document) ?? { rev: 0, savedRev: 0 }
        const canUnload = rev === savedRev || this.hocuspocus.isShuttingDown
        return canUnload ? Promise.resolve() : Promise.reject(new Error())
      },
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
      ws.on('pong', () => {
        entry.silentBeats = 0
        // 页面切到后台后，浏览器会让它很久才发一次消息。告诉协作库这个连接还在，不然 60 秒没消息就会被断开。
        client.touch()
      })
      ws.on('message', (data: Buffer) => client.handleMessage(new Uint8Array(data)))
      ws.on('close', (code, reason) => {
        this.open.delete(ws)
        client.handleClose({ code, reason: reason.toString() })
      })
      ws.on('error', () => ws.terminate())
    })
  }

  /** 能打开时返回能不能写；打不开时抛出带 reason 的错误，页面据此显示「已删除」或「读取失败」。 */
  private async admit(name: string, context: ConnectionContext): Promise<boolean> {
    const scriptId = scriptIdOf(name)
    const access = scriptId ? await this.accessOf(context, scriptId) : null
    if (!scriptId || !access) throw Object.assign(new Error('剧本不存在'), { reason: 'gone' })
    if (this.hocuspocus.documents.has(name)) return access.canEdit
    try {
      Y.applyUpdate(new Y.Doc(), (await this.stored(scriptId)).state)
    } catch (error) {
      console.error(`[读取剧本 ${scriptId}]`, error)
      throw Object.assign(new Error('读取失败'), { reason: 'broken' })
    }
    return access.canEdit
  }

  /** 剧本现在的情况，和这个连接能不能写。剧本删了或者人停用了，返回 null。 */
  private async accessOf({ userId, outdated }: ConnectionContext, scriptId: string) {
    const [user, script] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId } }),
      this.db.script.findFirst({ where: { id: scriptId, deletedAt: null, project: { deletedAt: null } } }),
    ])
    if (!user || user.disabledAt || !script) return null
    return { user, script, canEdit: !outdated && canEditScript(user.role, script.status) }
  }

  private async stored(scriptId: string) {
    const row = await this.db.scriptDoc.findUnique({ where: { scriptId }, include: { script: true } })
    if (!row) throw notFound('剧本')
    if (!isAsSaved(row)) throw new ApiError('internal', '这份剧本的内容坏了，打不开')
    return row
  }

  /** 重新判断这个连接能不能写，并把剧本的最新情况告诉页面。 */
  private async refreshConnection(connection: Connection): Promise<void> {
    const { document } = connection
    const scriptId = scriptIdOf(document.name)!
    const access = await this.accessOf(connection.context as ConnectionContext, scriptId)
    // 查数据库时剧本可能刚好锁上，所以查完再看一次。
    const canEdit = (access?.canEdit ?? false) && !this.tracking.get(document)!.locked
    connection.readOnly = !canEdit
    if (!access) return tell(connection, { t: 'gone' })
    const { status, title, defaultTarget } = access.script
    const { version } = this
    const ai = aiFor(access.user, this.aiOf(scriptId))
    tell(connection, { t: 'state', canEdit, status, title, defaultTarget, ai, version, format: FORMAT_VERSION })
  }

  private async welcome(connection: Connection): Promise<void> {
    await this.refreshConnection(connection)
    const { rev, announced, savedAt, failure } = this.tracking.get(connection.document)!
    tell(connection, announced ? { t: 'dirty', rev } : { t: 'saved', rev, at: savedAt.toISOString() })
    if (failure) tell(connection, { t: 'save-failed', reason: failure })
  }

  private track(document: Document, savedAt: Date, locked: boolean): void {
    const tracking: Tracking = {
      rev: 0,
      savedRev: 0,
      failure: null,
      changedAt: null,
      announced: false,
      savedAt,
      editorId: null,
      locked,
    }
    this.tracking.set(document, tracking)
    document.on('update', (_update: Uint8Array, origin: unknown) => {
      tracking.rev += 1
      tracking.changedAt ??= Date.now()
      tracking.editorId = originUser(origin) ?? tracking.editorId
      if (tracking.announced) return
      tracking.announced = true
      this.send(document, { t: 'dirty', rev: tracking.rev })
    })
  }

  private async save(scriptId: string, document: Document): Promise<void> {
    repairScriptDoc(document)
    const tracking = this.tracking.get(document)!
    const { rev, savedRev, editorId } = tracking
    // 主机自己打开又关上时也会叫到这里。没改过就不写，不然「最后修改时间」会变。
    if (rev === savedRev) return
    tracking.announced = false
    try {
      // 到 await 之前都是同步的：快照正好包含第 rev 次为止的改动。
      const content = withSha256(Y.encodeStateAsUpdate(document))
      const { segmentCount, shotCount, totalTenths } = buildOutline(readScriptDoc(document), 0)
      const savedAt = new Date()
      // 用 updateMany：剧本恰好被彻底删除时，不会报错反复重试。
      await this.db.$transaction([
        this.db.scriptDoc.updateMany({ where: { scriptId }, data: { ...content, format: FORMAT_VERSION, savedAt } }),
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
      tracking.savedRev = rev
      tracking.failure = null
      this.send(document, { t: 'saved', rev, at: savedAt.toISOString() })
    } catch (error) {
      tracking.announced = true
      const reason = String((error as Error).message).includes('SQLITE_FULL') ? '主机硬盘写满了' : '写入主机硬盘失败'
      tracking.failure = reason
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
    for (const document of this.hocuspocus.documents.values()) {
      this.send(document, { t: 'beat' })
      const { changedAt } = this.tracking.get(document)!
      if (changedAt !== null && Date.now() - changedAt >= this.versionEveryMs) void this.keepVersion(document)
    }
    for (const [ws, session] of this.open) {
      if (session.silentBeats >= MAX_SILENT_BEATS) ws.terminate()
      session.silentBeats += 1
      ws.ping()
    }
  }

  /** 自动存一个版本。 */
  private keepVersion(document: Document, at?: Date): Promise<void> {
    const { editorId: userId } = this.tracking.get(document)!
    const scriptId = scriptIdOf(document.name)!
    return this.keep(document, (doc) => addAutoVersion(this.db, { scriptId, doc, userId, at }))
  }

  /** 把现在的内容存成版本，add 返回有没有存。存不下不影响写字和保存，过一阵再自动存。 */
  private async keep(document: Document, add: (doc: PMNode) => Promise<boolean>): Promise<void> {
    const tracking = this.tracking.get(document)!
    tracking.changedAt = null
    try {
      // 马上读出来：排队的时候，内容可能又变了。
      const doc = readScriptDoc(document)
      if (await this.keeping.add(() => add(doc))) this.send(document, { t: 'history' })
    } catch (error) {
      console.error(`[存版本 ${document.name}]`, error)
      tracking.changedAt ??= Date.now()
    }
  }

  private send(document: Document, message: ServerMessage): void {
    document.broadcastStateless(JSON.stringify(message))
  }

  /** 主机内存里的每份剧本：哪些人开着；正写不进硬盘时，是什么原因。 */
  get opened(): Map<string, { userIds: string[]; failure: string | null }> {
    return new Map(
      [...this.hocuspocus.documents.values()].map((document) => [
        scriptIdOf(document.name)!,
        {
          userIds: document.getConnections().map(({ context }) => (context as ConnectionContext).userId),
          failure: this.tracking.get(document)!.failure,
        },
      ]),
    )
  }

  /** 告诉正开着这份剧本的每个窗口。 */
  announce(scriptId: string, message: ServerMessage): void {
    const document = this.hocuspocus.documents.get(documentName(scriptId))
    if (document) this.send(document, message)
  }

  /** 剧本现在的内容：有人开着就用内存里的，否则读数据库。 */
  async read(scriptId: string): Promise<Y.Doc> {
    const live = this.hocuspocus.documents.get(documentName(scriptId))
    const copy = new Y.Doc()
    Y.applyUpdate(copy, live ? Y.encodeStateAsUpdate(live) : (await this.stored(scriptId)).state)
    return copy
  }

  /** 剧本现在的内容，存版本用。 */
  async snapshot(scriptId: string): Promise<PMNode> {
    const live = this.hocuspocus.documents.get(documentName(scriptId))
    if (live) repairScriptDoc(live)
    return readScriptDoc(await this.read(scriptId))
  }

  /** 以这个人的身份在主机上打开剧本，做完再关上。做的时候剧本一直留在内存里。 */
  private async hold(
    scriptId: string,
    userId: string,
    work: (document: Document, tracking: Tracking, edit: (change: () => void) => Promise<void>) => Promise<void>,
  ): Promise<void> {
    const context: ConnectionContext = { userId, deviceId: '', outdated: false }
    const direct = await this.hocuspocus.openDirectConnection(documentName(scriptId), context)
    try {
      const document = direct.document!
      await work(document, this.tracking.get(document)!, (change) => direct.transact(change))
    } finally {
      await direct.disconnect()
    }
  }

  /**
   * 批准。先锁住，谁也写不进来了，再把这一刻的内容存好，交给 finish 存版本、改状态。
   * 哪一步失败都解锁，当作没有批准过。
   */
  approve(scriptId: string, userId: string, finish: (doc: PMNode) => Promise<void>): Promise<void> {
    return this.hold(scriptId, userId, async (document, tracking) => {
      if (tracking.locked) throw new ApiError('conflict', '已经有人在批准这份剧本了')
      tracking.locked = true
      // 有的消息已经过了上面那道检查，正要写进来，所以现有的连接也要马上改。
      for (const connection of document.getConnections()) connection.readOnly = true
      try {
        await document.saveMutex.runExclusive(() => this.save(scriptId, document))
        await finish(readScriptDoc(document))
        tracking.changedAt = null
      } catch (error) {
        tracking.locked = false
        throw error
      } finally {
        await this.refresh()
      }
    })
  }

  /** 退回草稿，finish 里改状态。剧本要在内存里开着才能改：别人正好在打开它时，读到的可能还是「已批准」。 */
  reopen(scriptId: string, userId: string, finish: () => Promise<void>): Promise<void> {
    return this.hold(scriptId, userId, async (_document, tracking) => {
      await finish()
      tracking.locked = false
      await this.refresh()
    })
  }

  /** 改动之前，用 save 存下现在的内容。存的时候又有人写了就重存。大家写个不停，一直存不到最新的，返回 false。 */
  private async backUp(document: Document, tracking: Tracking, save: (doc: PMNode) => Promise<void>): Promise<boolean> {
    for (let tries = 0; tries < MAX_BACKUPS; tries += 1) {
      repairScriptDoc(document)
      const { rev } = tracking
      await save(readScriptDoc(document))
      if (rev === tracking.rev) return true
    }
    return false
  }

  /** 把正文换成旧版本的样子，算这个人的一次编辑。换掉的内容先存成「恢复前」的版本。 */
  restore(scriptId: string, { id: userId, name }: Person, target: { id: string; doc: PMNode }): Promise<void> {
    return this.hold(scriptId, userId, async (document, tracking, edit) => {
      const id = newId()
      const isBackedUp = await this.backUp(document, tracking, (doc) =>
        addVersion(this.db, { id, scriptId, kind: 'before_restore', doc, userId }, target.id),
      )
      if (!isBackedUp) throw new ApiError('conflict', '大家正写个不停，没有恢复成。请等大家停一下再试')
      if (tracking.locked) throw new ApiError('conflict', '剧本刚刚批准了，没有恢复成。要先退回草稿')
      // 从上面核对完到这里换完，中间没有等待，不会有人插进来写。
      const done = edit(() => {
        rewriteContent(document, target.doc)
        noteRestored(document, name)
      })
      tracking.changedAt = null
      await done
    })
  }

  /** AI 写的能不能放进这份剧本。写的时候剧本可能批准了、删除了，点的人可能不能写了，都抛出原因。 */
  async assertCanAdd(scriptId: string, userId: string): Promise<Script> {
    const access = await this.accessOf({ userId, deviceId: '', outdated: false }, scriptId)
    if (!access) {
      throw new ApiError('not_found', '剧本已经删除，或者点「AI 写分镜」的人已经停用，写的没有放进去')
    }
    if (access.script.status === 'approved') throw tooLate()
    if (!access.canEdit) throw new ApiError('forbidden', '点「AI 写分镜」的人现在只能看，写的没有放进去')
    return access.script
  }

  /** 把 AI 写好的放进剧本，算这个人的一次编辑，前后各存一个版本。返回它写的第一格的编号。 */
  async addStoryboard(scriptId: string, userId: string, storyboard: Storyboard): Promise<string> {
    const { defaultTarget } = await this.assertCanAdd(scriptId, userId)
    let first = ''
    await this.hold(scriptId, userId, async (document, tracking, edit) => {
      let id: string | undefined
      // 大家写个不停时，可能差最后几个字，照样放进去：那几个字还在正文里。
      await this.backUp(document, tracking, (doc) =>
        this.keeping.add(async () => {
          id ??= (await unnamedTwin(this.db, scriptId, doc)) ?? newId()
          await addVersion(this.db, { id, scriptId, kind: 'auto', name: 'AI 写之前', doc, userId })
        }),
      )
      // 可能刚好批准了。从这里核对完到放进去，中间没有等待。
      if (tracking.locked) throw tooLate()
      await edit(() => {
        first = insertStoryboard(document, storyboard, defaultTarget)
      })
      await this.keep(document, async (doc) => {
        await addVersion(this.db, { scriptId, kind: 'manual', name: 'AI 写的原稿', doc, userId })
        return true
      })
    })
    return first
  }

  /**
   * 让 Agent 改剧本，算这个人的一次编辑，前后各存一个版本，by 是哪个应用。接着它自己上次改的，还算同一次，不多存。
   * change 先在副本上试一遍，它抛错就什么都没动，也不存版本。返回刚改完的正文。
   */
  async edit(scriptId: string, userId: string, by: string, change: (ydoc: Y.Doc) => void): Promise<PMNode> {
    let result: PMNode | undefined
    await this.hold(scriptId, userId, async (document, tracking, edit) => {
      const trial = new Y.Doc()
      Y.applyUpdate(trial, Y.encodeStateAsUpdate(document))
      change(trial)

      const name = `${by} 改的`
      let backup: string | undefined
      let own: string | undefined
      await this.backUp(document, tracking, (doc) =>
        this.keeping.add(async () => {
          const last = await latestVersion(this.db, scriptId)
          const isKept = last?.content === JSON.stringify(doc)
          own = isKept && last.name === name ? last.id : undefined
          // 存过一样的，又有名字，历史里看得出来，不用再存。没有名字的补上名字。
          if (isKept && (last.kind !== 'auto' || last.name !== null)) return
          backup ??= isKept ? last.id : newId()
          await addVersion(this.db, { id: backup, scriptId, kind: 'auto', name: `${by} 改之前`, doc, userId })
        }),
      )
      // 可能刚好批准了，或者别人又写了。从这里到改完，中间没有等待。
      if (tracking.locked) throw lockedError('修改')
      await edit(() => {
        change(document)
        result = readScriptDoc(document)
      })
      await this.keep(document, async (doc) => {
        await addVersion(this.db, { id: own, scriptId, kind: 'auto', name, doc, userId })
        return true
      })
    })
    return result!
  }

  aiOf(scriptId: string): AiState {
    return this.ai.get(scriptId) ?? { state: 'idle' }
  }

  /**
   * 现在各份剧本里 AI 怎么样，记下来不再变。要和数据库里的一起看时，先拿这个，再读数据库：
   * 反过来的话，中间正好写好的那份，会变成「写完了，却是 0 格」。
   */
  aiNow(): (scriptId: string) => AiState {
    const now = new Map(this.ai)
    return (scriptId) => now.get(scriptId) ?? { state: 'idle' }
  }

  /** 马上记下 AI 在这份剧本里怎么样了，再告诉正开着它的每个窗口。没告诉成也接着写，不然会一直停在「正在写」。 */
  async setAi(scriptId: string, ai: AiState): Promise<void> {
    this.ai.set(scriptId, ai)
    const document = this.hocuspocus.documents.get(documentName(scriptId))
    if (!document) return
    await this.refreshDocument(document).catch((error: unknown) => {
      console.error(`[告诉窗口 AI 写得怎么样 ${scriptId}]`, error)
    })
  }

  /**
   * 身份、剧本名、状态或删除有变化后调用，正开着剧本的人立即生效。
   * 不能靠断开连接来实现：主机断开单个剧本的连接后，页面不会自动重新登录。
   */
  async refresh(): Promise<void> {
    for (const document of this.hocuspocus.documents.values()) await this.refreshDocument(document)
  }

  private async refreshDocument(document: Document): Promise<void> {
    await Promise.all(document.getConnections().map((connection) => this.refreshConnection(connection)))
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
    await this.keeping.done()
    for (const ws of this.open.keys()) ws.terminate()
    this.sockets.close()
  }
}
