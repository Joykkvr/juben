import { once } from 'node:events'
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { documentName, paths, serverMessageSchema } from '@juben/contract'
import type { ServerMessage } from '@juben/contract'
import { contentOf, FORMAT_VERSION } from '@juben/script'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import type { Computer } from './harness.ts'
import { later } from './temporary.ts'

export async function until(check: () => boolean, what: string, timeout = 10_000): Promise<void> {
  const deadline = Date.now() + timeout
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`等了 ${timeout} 毫秒，还没有等到：${what}`)
    await new Promise((done) => setTimeout(done, 10))
  }
}

export const textOf = (doc: Y.Doc): string => contentOf(doc).toString()

/** 一个打开着剧本的窗口，只有协作部分，没有编辑器。 */
export class Peer {
  readonly doc = new Y.Doc()
  readonly messages: ServerMessage[] = []
  readonly closes: number[] = []
  failure: string | null = null
  readonly provider: HocuspocusProvider
  private readonly socket: HocuspocusProviderWebsocket

  constructor(computer: Computer, scriptId: string, format: number) {
    class SocketWithCookie extends WebSocket {
      constructor(url: string) {
        super(url, { headers: { cookie: computer.cookie, origin: computer.origin } })
        // 收尾时可能还在重连，没连上就关会报错。协作库这时已经不听了，得有人接着，不然整轮测试算失败。
        this.on('error', () => {})
      }
    }
    this.socket = new HocuspocusProviderWebsocket({
      url: `${computer.origin.replace('http', 'ws')}${paths.collab}?format=${format}`,
      WebSocketPolyfill: SocketWithCookie,
      delay: 100,
      minDelay: 100,
      maxDelay: 300,
      onClose: ({ event }) => this.closes.push(event.code),
    })
    this.provider = new HocuspocusProvider({
      websocketProvider: this.socket,
      name: documentName(scriptId),
      document: this.doc,
      token: 'cookie',
      onStateless: ({ payload }) => this.messages.push(serverMessageSchema.parse(JSON.parse(payload))),
      onAuthenticationFailed: ({ reason }) => (this.failure = reason),
    })
    this.provider.attach()
    later(() => {
      this.provider.destroy()
      this.socket.destroy()
    })
  }

  async ready(): Promise<this> {
    await until(() => this.provider.synced && this.last('state') !== undefined, '剧本打开')
    return this
  }

  last<T extends ServerMessage['t']>(type: T): Extract<ServerMessage, { t: T }> | undefined {
    return this.messages.findLast((message): message is Extract<ServerMessage, { t: T }> => message.t === type)
  }

  /** 等到主机说已经存进硬盘。 */
  async saved(): Promise<void> {
    await until(() => !this.provider.hasUnsyncedChanges, '改动送到主机')
    await until(() => (this.last('saved')?.rev ?? -1) >= (this.last('dirty')?.rev ?? 0), '保存完成')
  }

  get text(): string {
    return textOf(this.doc)
  }

  /** 在第 index 个内容块的第一段文字末尾追加。 */
  type(index: number, text: string): void {
    let target = contentOf(this.doc).get(index)
    while (target instanceof Y.XmlElement) {
      if (target.length === 0) target.insert(0, [new Y.XmlText()])
      target = target.get(0)
    }
    target.insert(target.length, text)
  }
}

/** 在这台电脑上打开一份剧本。format 是页面自己的剧本格式号。 */
export const open = (computer: Computer, scriptId: string, format = FORMAT_VERSION): Peer =>
  new Peer(computer, scriptId, format)

/** 协作消息里的一段内容：前面写着长度。 */
function part(content: string | Uint8Array): number[] {
  const bytes = Buffer.from(content)
  const length: number[] = []
  for (let rest = bytes.length; ; rest >>>= 7) {
    length.push(rest < 128 ? rest : (rest & 127) | 128)
    if (rest < 128) return [...length, ...bytes]
  }
}

/**
 * 不经过页面，自己拼消息。先只连上，返回的函数再把登录和一笔改动紧挨着发出去，不等主机回应，得到主机收没收下。
 */
export async function dial(computer: Computer, scriptId: string, format = FORMAT_VERSION) {
  const url = `${computer.origin.replace('http', 'ws')}${paths.collab}?format=${format}`
  const socket = new WebSocket(url, { headers: { cookie: computer.cookie, origin: computer.origin } })
  later(() => socket.terminate())
  await once(socket, 'open')
  const name = part(documentName(scriptId))
  return (update: Uint8Array) => {
    socket.send(Uint8Array.from([...name, 2, 0, ...part('cookie')]))
    socket.send(Uint8Array.from([...name, 0, 2, ...part(update)]))
    return new Promise<boolean>((done) => {
      socket.on('message', (data: Buffer) => {
        if (data[name.length] === 8) done(data[name.length + 1] === 1)
      })
    })
  }
}
