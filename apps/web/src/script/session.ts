import { HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { BEAT_TIMEOUT_MS, documentName, paths, presenceSchema, serverMessageSchema } from '@juben/contract'
import type { Person, Presence, ServerMessage } from '@juben/contract'
import { contentOf, DEFAULT_TARGET_SECONDS, FORMAT_VERSION, ScriptUndoManager } from '@juben/script'
import * as Y from 'yjs'
import { createStore } from 'zustand/vanilla'
import { PausableProvider } from './provider.ts'

export type SaveState = { state: 'saving' } | { state: 'saved'; at: Date } | { state: 'failed'; reason: string }

export interface SessionState {
  /** 打开中、可以用、已经被删除、读不出来。 */
  phase: 'opening' | 'ready' | 'gone' | 'broken'
  online: boolean
  canEdit: boolean
  /** 主机升级后：reload 可以直接刷新；locked 表示剧本格式变了，要先抄走没送到的内容。 */
  upgrade: 'none' | 'reload' | 'locked'
  title: string
  defaultTarget: number
  save: SaveState
  /** 其他正开着这份剧本的窗口。 */
  others: Presence[]
}

export const isEditable = ({ phase, online, canEdit }: SessionState): boolean => phase === 'ready' && online && canEdit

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
    upgrade: 'none',
    title: '',
    defaultTarget: DEFAULT_TARGET_SECONDS,
    save: { state: 'saved', at: new Date() },
    others: [],
  }))
  private readonly socket: HocuspocusProviderWebsocket
  private readonly cleanups: (() => void)[] = []
  private lastHeard = 0
  private dirtyRev = 0
  private savedRev = 0
  private savedAt = new Date()
  private hostVersion = ''

  constructor(scriptId: string, me: Person, onDisconnect: () => void) {
    this.me = me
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
        this.dirtyRev = this.savedRev = 0
        this.refresh()
        onDisconnect()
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
    this.provider.attach()
    this.presence().on('change', () => this.refreshOthers())
    this.setPresence('user', me)

    const timer = setInterval(() => this.refresh(), 1_000)
    this.cleanups.push(() => clearInterval(timer))
    this.listen('offline', () => this.store.setState({ online: false }))
    this.listen('beforeunload', (event) => {
      if (this.provider.hasUnsyncedChanges) event.preventDefault()
    })
  }

  setPresence<K extends keyof Presence>(key: K, value: Presence[K]): void {
    this.presence().setLocalStateField(key, value)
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
        this.dirtyRev = message.rev
        break
      case 'saved':
        this.savedRev = message.rev
        this.savedAt = new Date(message.at)
        break
      case 'save-failed':
        this.store.setState({ save: { state: 'failed', reason: message.reason } })
        return
      case 'state': {
        const { canEdit, title, defaultTarget } = message
        this.hostVersion = message.version
        this.store.setState({ canEdit, title, defaultTarget, upgrade: upgradeFor(message) })
        break
      }
      case 'gone':
        this.store.setState({ phase: 'gone', canEdit: false })
        break
      case 'beat':
    }
    this.refresh()
  }

  private refresh(): void {
    const { phase, save, upgrade } = this.store.getState()
    const online = navigator.onLine && this.provider.synced && Date.now() - this.lastHeard < BEAT_TIMEOUT_MS
    const settled = !this.provider.hasUnsyncedChanges && this.savedRev >= this.dirtyRev
    if (online && phase === 'opening') this.store.setState({ phase: 'ready' })
    if (online !== this.store.getState().online) this.store.setState({ online })

    // 保存失败的提示一直留到真正存进去为止。
    if (settled) {
      if (save.state !== 'saved' || save.at !== this.savedAt)
        this.store.setState({ save: { state: 'saved', at: this.savedAt } })
    } else if (save.state === 'saved') {
      this.store.setState({ save: { state: 'saving' } })
    }
    if (upgrade === 'reload' && online && settled) {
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
