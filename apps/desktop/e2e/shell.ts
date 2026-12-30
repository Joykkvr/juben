import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { api, createClient } from '@juben/contract'
import { _electron, expect, test as base } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import electronPath from 'electron'

const QUIET = join(import.meta.dirname, 'quiet.mjs')
const HOST_MAIN = join(import.meta.dirname, '../dist/host/apps/server/src/main.mjs')
const OWNER_KEY = 'e2e'

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  return port
}

/** 测试结束时要收拾的东西，后来的先收。 */
type Later = (clean: () => unknown) => void

/** 一台装着 Plume 的电脑。设置和数据都在临时文件夹里。 */
export class Computer {
  readonly directory: string
  readonly dataDir: string
  readonly port: number
  /** 打开应用时另外带上的环境变量。 */
  readonly extra: Record<string, string> = {}
  private readonly later: Later
  private app: ElectronApplication | null = null
  /** 应用退出以后就没法再问它要进程了，所以一打开就记下来。 */
  private child: ChildProcess | null = null

  constructor(directory: string, port: number, later: Later) {
    this.directory = directory
    this.dataDir = join(directory, '剧本数据')
    this.port = port
    this.later = later
    mkdirSync(join(directory, 'shell'))
    writeFileSync(join(directory, 'shell/settings.json'), JSON.stringify({ port }))
  }

  private get env(): Record<string, string> {
    const shellDir = join(this.directory, 'shell')
    return { ...(process.env as Record<string, string>), ...this.extra, PLUME_SHELL_DIR: shellDir }
  }

  get settings(): Record<string, unknown> {
    return JSON.parse(readFileSync(join(this.directory, 'shell/settings.json'), 'utf8'))
  }

  get running(): ElectronApplication {
    return this.app!
  }

  /** 应用已经退出，或者等到它退出。 */
  get exited(): Promise<unknown> {
    const child = this.child!
    return child.exitCode === null && child.signalCode === null ? once(child, 'exit') : Promise.resolve()
  }

  /** 做了这件事以后应用会退出，等它退完。 */
  async leaveBy(action: () => Promise<void>): Promise<void> {
    const { exited } = this
    // 应用退得快的时候，这一步等不到回话。
    await action().catch(() => {})
    await exited
  }

  /** 打开应用。弹出来的对话框不会真的出现，都记在 asked 里，按 answer 回答。 */
  async start(...args: string[]): Promise<Page> {
    await this.startHidden(...args)
    return this.running.windows()[0] ?? this.running.waitForEvent('window')
  }

  async startHidden(...args: string[]): Promise<void> {
    const app = await _electron.launch({ args: [QUIET, ...args], env: this.env })
    const child = app.process()
    this.app = app
    this.child = child
    this.later(() => child.kill('SIGKILL'))
    await app.evaluate(({ dialog, shell }) => {
      const record = Object.assign(globalThis, { asked: [] as string[], opened: [] as string[], answer: 0 })
      const reply = (...options: unknown[]) => {
        record.asked.push((options.at(-1) as { message: string }).message)
        return record.answer
      }
      dialog.showMessageBox = (...options: unknown[]) =>
        Promise.resolve({ response: reply(...options), checkboxChecked: false })
      dialog.showMessageBoxSync = reply
      shell.openExternal = (url) => Promise.resolve(void record.opened.push(url))
    })
  }

  /** 再启动一次应用，像用户又双击了图标。返回它的退出码。 */
  async startAgain(...args: string[]): Promise<unknown> {
    const child = spawn(electronPath as unknown as string, [QUIET, ...args], { env: this.env })
    this.later(() => child.kill('SIGKILL'))
    return (await once(child, 'exit'))[0]
  }

  answer(choice: number): Promise<void> {
    return this.running.evaluate((_electron, value) => void Object.assign(globalThis, { answer: value }), choice)
  }

  read(name: 'asked' | 'opened'): Promise<string[]> {
    return this.running.evaluate((_electron, key) => (globalThis as unknown as Record<string, string[]>)[key]!, name)
  }

  /** 选文件夹的窗口也不会出现，直接当作选了这个。 */
  async pick(directory: string): Promise<void> {
    await this.running.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] })
    }, directory)
  }

  closeWindow(): Promise<void> {
    return this.running.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  }

  /** 菜单、托盘里的「退出」和系统要求退出，最后都到这里。 */
  quit(): Promise<void> {
    return this.running.evaluate(({ app }) => app.quit())
  }

  hostPid(): Promise<number | undefined> {
    return this.running.evaluate(({ app }) => app.getAppMetrics().find(({ name }) => name === 'Plume 主机')?.pid)
  }

  /** 用邀请链接加入，进到首页。 */
  async join(link: string): Promise<Page> {
    const page = await this.start()
    await page.getByRole('button', { name: '加入已有的主机' }).click()
    await page.getByLabel('邀请链接').fill(link)
    await page.getByRole('button', { name: '加入', exact: true }).click()
    await expect(page.getByRole('heading', { name: '加入「青禾」' })).toBeVisible()
    await page.getByRole('button', { name: '加入' }).click()
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    return page
  }

  /** 选「当主机」，填好团队名和名字，进到首页。 */
  async becomeHost(): Promise<Page> {
    const page = await this.start()
    await page.getByRole('button', { name: '当主机' }).click()
    await this.pick(this.dataDir)
    await page.getByRole('button', { name: '换个位置' }).click()
    await expect(page.getByLabel('剧本存在哪里')).toHaveValue(this.dataDir)
    await page.getByRole('button', { name: '开始' }).click()
    await page.getByLabel('团队名').fill('青禾')
    await page.getByLabel('你的名字').fill('老张')
    await page.getByRole('button', { name: '开始使用' }).click()
    await expect(page.getByRole('heading', { name: '项目' })).toBeVisible()
    return page
  }
}

/** 别的电脑上的主机，用普通 Node 直接运行打包好的那一份。 */
export class RemoteHost {
  port: number
  private readonly dataDir: string
  private child: ChildProcess | null = null
  private cookie = ''

  constructor(dataDir: string, port: number) {
    this.dataDir = dataDir
    this.port = port
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`
  }

  async start(): Promise<void> {
    const args = ['--data', this.dataDir, '--port', String(this.port), '--owner-key', OWNER_KEY]
    const child = spawn(process.execPath, [HOST_MAIN, ...args])
    this.child = child
    await new Promise<void>((done, fail) => {
      child.stdout.on('data', (text) => String(text).includes('主机已启动') && done())
      child.once('exit', () => fail(new Error('主机没有启动')))
    })
  }

  async stop(): Promise<void> {
    if (!this.child || this.child.exitCode !== null) return
    const exited = once(this.child, 'exit')
    this.child.kill()
    await exited
  }

  /** 用管理员的身份调主机的接口。 */
  readonly call = createClient(async (path, init) => {
    const headers = { ...(init.headers as Record<string, string>), origin: this.url, cookie: this.cookie }
    const response = await fetch(this.url + path, { ...init, headers })
    this.cookie ||= response.headers.get('set-cookie')?.split(';')[0] ?? ''
    return response
  })

  async setUp(): Promise<void> {
    const setup = { teamName: '青禾', name: '老张' }
    await this.call(api.owner, { body: { key: OWNER_KEY, deviceName: '主机', setup } })
  }

  /** 一条能在这台电脑上用的邀请链接。 */
  async invite(name: string): Promise<string> {
    const { links } = await this.call(api.createMember, { body: { name, role: 'editor' } })
    return `${this.url}/join#${links[0]!.split('#')[1]}`
  }
}

export const test = base.extend<{
  /** 多要几台电脑时用。 */
  newComputer: () => Promise<Computer>
  computer: Computer
  remote: RemoteHost
  directory: string
  later: Later
}>({
  // eslint-disable-next-line no-empty-pattern
  later: async ({}, use) => {
    const cleaners: (() => unknown)[] = []
    await use((clean) => void cleaners.unshift(clean))
    // 一步没收拾成，后面的也要做完，不然进程会一直留着。
    const failed: unknown[] = []
    for (const clean of cleaners)
      await Promise.resolve()
        .then(clean)
        .catch((error) => failed.push(error))
    expect(failed).toEqual([])
  },
  directory: async ({ later }, use) => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'plume-shell-')))
    // Windows 上程序刚退出时文件可能还占着，多试几次。
    later(() => rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }))
    await use(directory)
  },
  newComputer: async ({ directory, later }, use) => {
    await use(async () => new Computer(mkdtempSync(join(directory, '电脑-')), await freePort(), later))
  },
  computer: async ({ newComputer }, use) => use(await newComputer()),
  remote: async ({ directory, later }, use) => {
    const host = new RemoteHost(join(directory, '别的主机'), await freePort())
    later(() => host.stop())
    await host.start()
    await host.setUp()
    await use(host)
  },
})
export { expect }
