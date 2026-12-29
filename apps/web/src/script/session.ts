import { HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { BEAT_TIMEOUT_MS, documentName, paths, presenceSchema, serverMessageSchema } from '@juben/contract'
import type { Person, Presence, ScriptStatus, ServerMessage } from '@juben/contract'
import {
  contentOf,
  DEFAULT_TARGET_SECONDS,
  FORMAT_VERSION,
  onRestored,
  readScriptDoc,
  ScriptUndoManager,
} from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import * as Y from 'yjs'
import { createStore } from 'zustand/vanilla'
import { PausableProvider } from './provider.ts'

export type SaveState =
  | { state: 'saving' }
  | { state: 'saved'; at: Date }
  | { state: 'failed'; reason: string }
  /** 主机没有收下：刚写完还没送到，剧本就变成只读了。 */
  | { state: 'refused' }

export interface SessionState {
  /** 打开中、可以用、已经被删除、读不出来。 */
  phase: 'opening' | 'ready' | 'gone' | 'broken'
  online: boolean
  canEdit: boolean
  /** 刚打开、主机还没说时是 null。 */
  status: ScriptStatus | null
  /** 主机升级后：reload 可以直接刷新；locked 表示剧本格式变了，要先抄走没送到的内容。 */
  upgrade: 'none' | 'reload' | 'locked'
  title: string
  defaultTarget: number
  save: SaveState
  /** 自己写的内容里，还有没存进主机硬盘的。 */
  unsaved: boolean
  /** 其他正开着这份剧本的窗口。 */
  others: Presence[]
}

export const isEditable = ({ phase, online, canEdit }: SessionState): boolean => phase === 'ready' && online && canEdit

/** 其他正在写的人，同一个人开几个窗口只算一次。 */
export const writersOf = ({ me, store }: ScriptSession): string[] => {
  const writers = store.getState().others.filter(({ user, writing }) => user.id !== me.id && writing.length > 0)
  return [...new Map(writers.map(({ user }) => [user.id, user.name])).values()]
}

export interface SessionEvents {
  onDisconnect(): void
  /** 刚连上，或者身份、状态、剧本名变了：读过的都可能旧了，断线时漏掉的通知也靠它补上。 */
  onState(): void
  onComments(): void
  onHistory(): void
  /** 开着的时候状态变了，断线时变的也算。 */
  onStatus(status: ScriptStatus): void
  /** 整份内容被这个人换成了旧版本。自己断线时写的还没送到的，换之前的样子在 unsent 里。 */
  onRestored(by: string, unsent: PMNode | null): void
}

/** 开着弹窗、评论写到一半、秒数还没填完，这时候不能自己刷新页面。 */
const isHalfDone = (): boolean =>
  document.querySelector('[role=dialog], textarea:focus, textarea:not(:placeholder-shown), .seconds-input:focus') !==
  null

/** 一份打开的剧本：和主机的连接、保存状态、在线的人、撤销。 */
export class ScriptSession {
  readonly me: Person
  readonly doc = new Y.Doc()
  readonly undo = new ScriptUndoManager(contentOf(this.doc))
  readonly provider: PausableProvider
  readonly store = createStore<SessionState>(() => ({
    phase: 'opening',
    online: false,
    canEdit: false,
    status: null,
    upgrade: 'none',
    title: '',
    defaultTarget: DEFAULT_TARGET_SECONDS,
    save: { state: 'saved', at: new Date() },
    unsaved: false,
    others: [],
  }))
  private readonly events: SessionEvents
  private readonly socket: HocuspocusProviderWebsocket
  private readonly cleanups: (() => void)[] = []
  private lastHeard = 0
  private wentOffline = 0
  /** 这次连上以后，主机有没有说过保存到了哪里。说过，下面两个数才有意义。 */
  private toldSaved = false
  private dirtyRev = 0
  private savedRev = 0
  private savedAt = new Date()
  private hostVersion = ''
  private left = false
  /** 重新连上、合并别人的改动之前的内容。自己有没送到的才留。 */
  private unsent: PMNode | null = null

  constructor(scriptId: string, me: Person, events: SessionEvents) {
    this.me = me
    this.events = events
    this.doc.on('update', (_update: Uint8Array, origin: unknown) => {
      if (origin !== this.provider && !this.store.getState().unsaved) this.store.setState({ unsaved: true })
    })
    this.doc.on('beforeTransaction', ({ origin }) => {
      if (origin !== this.provider) return
      const isMerging = this.store.getState().unsaved && !this.provider.synced
      this.unsent = isMerging ? readScriptDoc(this.doc) : null
    })
    onRestored(this.doc, (by) => {
      if (this.store.getState().phase === 'opening') return
      // 之前的步骤都是在换掉的内容上做的，再撤销会把旧字拼回来。
      this.undo.clear()
      if (!this.left || this.unsent) this.events.onRestored(by, this.unsent)
    })
    const url = new URL(`${paths.collab}?format=${FORMAT_VERSION}`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    this.socket = new HocuspocusProviderWebsocket({
      url: url.href,
      // 三个间隔要一起设：最短间隔默认 1 秒，比其他两个大时它会直接放弃重连。
      delay: 500,
      minDelay: 500,
      maxDelay: 3_000,
      messageReconnectTimeout: BEAT_TIMEOUT_MS,
      onMessage: () => (this.lastHeard = Date.now()),
      onDisconnect: () => {
        // 主机可能是重启了，断线前送到的内容不一定存进了硬盘。等连上后它重新说。
        this.toldSaved = false
        this.dirtyRev = this.savedRev = 0
        this.refresh()
        events.onDisconnect()
      },
    })
    this.provider = new PausableProvider({
      websocketProvider: this.socket,
      name: documentName(scriptId),
      document: this.doc,
      // 登录信息在 cookie 里，这里只是协作库要求必填。
      token: 'cookie',
      onSynced: () => this.refresh(),
      onUnsyncedChanges: () => this.refresh(),
      onStateless: ({ payload }) => this.receive(serverMessageSchema.parse(JSON.parse(payload))),
      onAuthenticationFailed: ({ reason }) => {
        this.store.setState({ phase: reason === 'broken' ? 'broken' : 'gone' })
        this.socket.disconnect()
      },
    })
    this.provider.on('refused', () => this.store.setState({ save: { state: 'refused' } }))
    this.provider.attach()
    this.presence().on('change', () => this.refreshOthers())
    this.setPresence('user', me)

    const timer = setInterval(() => this.refresh(), 1_000)
    this.cleanups.push(() => clearInterval(timer))
    this.listen('offline', () => {
      this.wentOffline = Date.now()
      this.refresh()
    })
    this.listen('beforeunload', (event) => {
      const { unsaved, online, save } = this.store.getState()
      // 已经送到主机、正等着存的不用拦，主机最多 3 秒就会存好。
      if (unsaved && (!online || this.provider.hasUnsyncedChanges || save.state === 'failed')) event.preventDefault()
    })
  }

  setPresence<K extends keyof Presence>(key: K, value: Presence[K]): void {
    this.presence().setLocalStateField(key, value)
  }

  /** 人离开了剧本页，连接留在后台补存内容。别人马上看不到这个窗口。 */
  hide(): void {
    this.left = true
    // 拼音拼到一半就离开时，还收着别人的改动。不放开的话，重连后也补送不了。
    this.provider.resume()
    this.presence().setLocalState(null)
  }

  destroy(): void {
    for (const cleanup of this.cleanups) cleanup()
    this.provider.destroy()
    this.socket.destroy()
    this.undo.destroy()
    this.doc.destroy()
  }

  private presence() {
    return this.provider.awareness!
  }

  private listen<K extends keyof WindowEventMap>(name: K, handler: (event: WindowEventMap[K]) => void): void {
    window.addEventListener(name, handler)
    this.cleanups.push(() => window.removeEventListener(name, handler))
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case 'dirty':
        this.toldSaved = true
        this.dirtyRev = message.rev
        break
      case 'saved':
        this.toldSaved = true
        this.savedRev = message.rev
        this.savedAt = new Date(message.at)
        break
      case 'save-failed':
        this.store.setState({ save: { state: 'failed', reason: message.reason } })
        return
      case 'state': {
        const { canEdit, status, title, defaultTarget } = message
        const before = this.store.getState()
        this.hostVersion = message.version
        // 又能写了：把刚才没收下的重新送一遍。
        if (canEdit && before.save.state === 'refused') this.provider.forceSync()
        this.store.setState({ canEdit, status, title, defaultTarget, upgrade: upgradeFor(message) })
        if (before.status !== null && before.status !== status && !this.left) this.events.onStatus(status)
        this.events.onState()
        break
      }
      case 'comments':
        this.events.onComments()
        break
      case 'history':
        this.events.onHistory()
        break
      case 'gone':
        this.store.setState({ phase: 'gone', canEdit: false })
        break
      case 'beat':
    }
    this.refresh()
  }

  private refresh(): void {
    const { phase, save, unsaved, upgrade } = this.store.getState()
    // 电脑报告断网后，又收到了主机的消息，就还算连着：主机就是这台电脑时，没有网络也能用。
    const heard = this.lastHeard > this.wentOffline && Date.now() - this.lastHeard < BEAT_TIMEOUT_MS
    const online = this.provider.synced && heard
    const settled = this.toldSaved ? !this.provider.hasUnsyncedChanges && this.savedRev >= this.dirtyRev : !unsaved
    if (settled && unsaved) this.store.setState({ unsaved: false })
    if (online && phase === 'opening') this.store.setState({ phase: 'ready' })
    if (online !== this.store.getState().online) this.store.setState({ online })

    // 保存失败的提示一直留到真正存进去为止。
    if (settled) {
      if (save.state !== 'saved' || save.at !== this.savedAt)
        this.store.setState({ save: { state: 'saved', at: this.savedAt } })
    } else if (save.state === 'saved') {
      this.store.setState({ save: { state: 'saving' } })
    }
    if (upgrade === 'reload' && online && settled && !this.left && !this.provider.isPaused && !isHalfDone()) {
      sessionStorage.setItem(RELOADED, this.hostVersion)
      location.reload()
    }
  }

  private refreshOthers(): void {
    const others: Presence[] = []
    this.presence()
      .getStates()
      .forEach((state, client) => {
        const presence = presenceSchema.safeParse(state)
        if (client !== this.doc.clientID && presence.success) others.push(presence.data)
      })
    this.store.setState({ others })
  }
}

const RELOADED = 'juben:reloaded-for'

/** 同一个版本只自动刷新一次，免得主机给的页面不对时无限刷新。 */
function upgradeFor({ version, format }: { version: string; format: number }): SessionState['upgrade'] {
  if (version === __APP_VERSION__) return 'none'
  if (format !== FORMAT_VERSION) return 'locked'
  return sessionStorage.getItem(RELOADED) === version ? 'none' : 'reload'
}
