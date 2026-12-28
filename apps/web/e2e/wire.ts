import { connect, createServer } from 'node:net'
import type { AddressInfo, Socket } from 'node:net'

/** 夹在页面和主机之间的网线。浏览器自带的断网开关切不断已经建好的连接，要真的断网就从这里拔。 */
export class Wire {
  url = ''
  private isCut = false
  private readonly sockets = new Set<Socket>()
  private readonly server

  constructor(hostPort: number) {
    this.server = createServer((page) => {
      if (this.isCut) return void page.destroy()
      const host = connect(hostPort, '127.0.0.1')
      this.pass(page, host)
      this.pass(host, page)
    })
  }

  private pass(from: Socket, to: Socket): void {
    this.sockets.add(from)
    from.on('data', (data) => {
      if (!this.isCut) to.write(data)
    })
    from.on('error', () => {})
    from.on('close', () => {
      this.sockets.delete(from)
      if (!this.isCut) to.destroy()
    })
  }

  async open(): Promise<this> {
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
    return this
  }

  /** 拔掉：两边的数据都不通，但连接不会马上报错，和无线网掉线一样。 */
  cut(): void {
    this.isCut = true
  }

  /** 插回去。原来的连接已经没用了，页面要重新连。 */
  restore(): void {
    for (const socket of this.sockets) socket.destroy()
    this.isCut = false
  }

  close(): void {
    this.server.close()
    for (const socket of this.sockets) socket.destroy()
  }
}
