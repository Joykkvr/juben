import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { api, createClient } from '@juben/contract'
import type { Role } from '@juben/contract'
import { expect, test as base } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { Wire } from './wire.ts'

const MAIN = fileURLToPath(new URL('../../server/src/main.ts', import.meta.url))
export const OWNER_KEY = 'e2e'

/** 真实的主机程序，用临时文件夹存数据。每个测试各开一个，互不影响。 */
export class Host {
  url = ''
  /** 页面里没有处理的错误，包括被安全策略拦下的脚本。测试结束时必须是空的。 */
  readonly problems: string[] = []
  /** 主机眼里的用户文件夹。也是临时的，不然会改到这台电脑上真的 Codex、Cursor 配置。 */
  readonly home: string
  private readonly browser: Browser
  private readonly dir: string
  private readonly env: Record<string, string>
  private child: ChildProcess | null = null
  private ownerPage: Promise<Person> | null = null
  private readonly wires: Wire[] = []

  constructor(browser: Browser, dir: string, env: Record<string, string>) {
    this.browser = browser
    this.dir = dir
    this.home = join(dir, 'home')
    this.env = { HOME: this.home, USERPROFILE: this.home, ...env }
  }

  /** 重启时沿用原来的端口，和真实情况一样。 */
  async start(): Promise<void> {
    const port = this.url ? new URL(this.url).port : '0'
    await mkdir(this.home, { recursive: true })
    const args = [MAIN, '--data', join(this.dir, 'data'), '--port', port, '--owner-key', OWNER_KEY]
    const child = spawn(process.execPath, args, { env: { ...process.env, ...this.env } })
    this.child = child
    this.url = await new Promise<string>((done, fail) => {
      let output = ''
      const read = (chunk: Buffer) => {
        output += String(chunk)
        const found = /(http:\/\/127\.0\.0\.1:\d+)\/owner/.exec(output)
        if (found) done(found[1]!)
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.once('exit', () => fail(new Error(`主机没有启动：${output}`)))
    })
  }

  /** 默认直接杀掉进程，相当于程序崩溃。 */
  async stop(signal: NodeJS.Signals = 'SIGKILL'): Promise<void> {
    const child = this.child
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    await new Promise((done) => {
      child.once('exit', done)
      child.kill(signal)
    })
  }

  /** 让主机卡住，连接不断开。Windows 做不到。 */
  pause(): void {
    this.child!.kill('SIGSTOP')
  }

  resume(): void {
    this.child!.kill('SIGCONT')
  }

  /** 经过一根网线打开页面，用来试断网。 */
  async wire(): Promise<Wire> {
    const wire = await new Wire(Number(new URL(this.url).port)).open()
    this.wires.push(wire)
    return wire
  }

  /** 测试结束时调用，不管有没有通过，不然主机程序会一直留着。 */
  async close(): Promise<void> {
    for (const wire of this.wires) wire.close()
    await this.stop()
    // Windows 上程序刚退出时文件可能还占着，多试几次。
    await rm(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }

  /** 一个全新的浏览器环境，还没有加入。 */
  async stranger(): Promise<Person> {
    const context = await this.browser.newContext({ baseURL: this.url })
    const call = createClient(async (path, init) => {
      const reply = await context.request.fetch(path, {
        method: init.method!,
        headers: { ...(init.headers as Record<string, string>), origin: this.url },
        ...(init.body ? { data: init.body as string } : {}),
      })
      return new Response(new Uint8Array(await reply.body()), { status: reply.status() })
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => this.problems.push(error.message))
    page.on('console', (message) => {
      // 断网和主机重启时，浏览器自己会报连不上，这是预期的。
      const expected = /^(Failed to load resource|WebSocket connection)/.test(message.text())
      if (message.type() === 'error' && !expected) this.problems.push(message.text())
    })
    return { page, call }
  }

  owner(): Promise<Person> {
    this.ownerPage ??= this.stranger().then(async (person) => {
      const setup = { teamName: '青禾', name: '老张' }
      await person.call(api.owner, { body: { key: OWNER_KEY, deviceName: '主机', setup } })
      return person
    })
    return this.ownerPage
  }

  async member(name: string, role: Role = 'editor'): Promise<Person> {
    const owner = await this.owner()
    const invite = await owner.call(api.createMember, { body: { name, role } })
    const person = await this.stranger()
    await person.call(api.join, { body: { code: invite.links[0]!.split('#')[1]!, deviceName: `${name}的电脑` } })
    return person
  }

  async script(markdown: string, title = '出游'): Promise<string> {
    const owner = await this.owner()
    const project = await owner.call(api.createProject, { body: { name: '线上出游远行' } })
    return (await owner.call(api.createScript, { body: { projectId: project.id, title, markdown } })).id
  }
}

export interface Person {
  page: Page
  call: ReturnType<typeof createClient>
}

interface Fixtures {
  host: Host
  /** 多给主机程序的环境变量。 */
  env: Record<string, string>
}

export const test = base.extend<Fixtures>({
  env: [{}, { option: true }],
  host: async ({ browser, env }, use) => {
    const dir = await mkdtemp(join(tmpdir(), 'plume-e2e-'))
    const host = new Host(browser, dir, env)
    try {
      await host.start()
      await use(host)
      expect(host.problems).toEqual([])
    } finally {
      await host.close()
    }
  },
})
export { expect }
