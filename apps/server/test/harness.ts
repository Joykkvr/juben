import { generateKeyPairSync } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { api, createClient, paths } from '@juben/contract'
import type { Role } from '@juben/contract'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import Database from 'better-sqlite3'
import { vi } from 'vitest'
import * as Y from 'yjs'
import { startServer } from '../src/server.ts'
import type { ServerOptions } from '../src/server.ts'
import { later, temporaryDirectory } from './temporary.ts'

export const OWNER_KEY = 'test-owner-key'
/** 测试用的更新包签名钥匙。 */
export const upgradeKeys = generateKeyPairSync('ed25519')

/** 直接改数据库文件，用来造出正常操作做不出来的情况：过期、已批准、硬盘故障、数据损坏。 */
export function tamper(dataDir: string, sql: string, ...values: unknown[]): void {
  const db = new Database(join(dataDir, 'plume.db'))
  db.prepare(sql).run(...values)
  db.close()
}

/** 把一张表或者一个索引在文件里的第一页清掉，像硬盘坏了一处。返回坏了以后的文件内容。 */
export function damage(file: string, name: string): Buffer {
  const db = new Database(file, { readonly: true })
  const page = db.prepare<[string], number>('SELECT rootpage FROM sqlite_master WHERE name = ?').pluck().get(name)!
  const size = db.pragma('page_size', { simple: true }) as number
  db.close()
  const bytes = readFileSync(file).fill(0, (page - 1) * size, page * size)
  writeFileSync(file, bytes)
  return bytes
}

/**
 * 接下来启动的主机，每次碰数据库都先让出一下。平时一个请求从头到尾一口气做完，同时发生的事不会互相穿插，
 * 要靠它才试得出先后顺序的问题。
 */
export function slowDatabase(): void {
  const connect = Object.getOwnPropertyDescriptor(PrismaBetterSqlite3.prototype, 'connect')!
    .value as PrismaBetterSqlite3['connect']
  type Work = (...values: never[]) => Promise<unknown>
  const slow = <T extends object>(target: T, names: (keyof T)[]) => {
    for (const name of names) {
      const work = (target[name] as Work).bind(target)
      const slowly: Work = async (...values) => {
        await new Promise((done) => setTimeout(done, 1))
        return work(...values)
      }
      target[name] = slowly as T[keyof T]
    }
    return target
  }
  const spy = vi.spyOn(PrismaBetterSqlite3.prototype, 'connect').mockImplementation(async function (
    this: PrismaBetterSqlite3,
  ) {
    const adapter = slow(await connect.call(this), ['queryRaw', 'executeRaw'])
    const begin = adapter.startTransaction.bind(adapter)
    adapter.startTransaction = async (level) => slow(await begin(level), ['queryRaw', 'executeRaw', 'commit'])
    return adapter
  })
  later(() => spy.mockRestore())
}

/** 硬盘上实际存着的内容。 */
export function onDisk(dataDir: string, scriptId: string) {
  const db = new Database(join(dataDir, 'plume.db'), { readonly: true })
  const row = db
    .prepare('SELECT state, shot_count FROM script_docs JOIN scripts ON scripts.id = script_id WHERE script_id = ?')
    .get(scriptId) as { state: Buffer; shot_count: number }
  const count = db.prepare('SELECT count(*) AS count FROM versions WHERE script_id = ?')
  const versions = (count.get(scriptId) as { count: number }).count
  db.close()
  const doc = new Y.Doc()
  Y.applyUpdate(doc, row.state)
  return { doc, shotCount: row.shot_count, versions }
}

/** 数据文件夹里哪几个文件带着这些字。备份是压缩过的，解开再看。 */
export const filesHolding = (dataDir: string, words: string): string[] =>
  readdirSync(dataDir, { recursive: true, withFileTypes: true, encoding: 'utf8' })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => {
      const content = readFileSync(file)
      return (file.endsWith('.gz') ? gunzipSync(content) : content).includes(words)
    })

/** 日志里写了什么。JSON 会把 Error 变成空的，里面带着的密钥就看不出来。 */
export const inLogs = (logs: unknown[][]): string =>
  inspect(logs, { depth: null, maxArrayLength: null, maxStringLength: null })

/** 跟着剧本走的几张表里各剩几行。 */
export function rowsLeft(dataDir: string) {
  const db = new Database(join(dataDir, 'plume.db'), { readonly: true })
  const count = (table: string) => [table, (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n]
  const left = Object.fromEntries(['versions', 'script_events', 'comments'].map(count)) as Record<string, number>
  db.close()
  return left
}

/** 一台电脑：自己记着 cookie，像浏览器一样带上来源。 */
export class Computer {
  cookie = ''
  readonly origin: string
  readonly call = createClient((path, init) => this.fetch(path, init))

  constructor(port: number) {
    this.origin = `http://127.0.0.1:${port}`
  }

  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (!headers.has('origin')) headers.set('origin', this.origin)
    if (this.cookie) headers.set('cookie', this.cookie)
    const response = await fetch(this.origin + path, { ...init, headers })
    const [cookie] = response.headers.getSetCookie()
    if (cookie) this.cookie = cookie.split(';')[0]!
    return response
  }
}

/** 最小的一张图片。后面多几个字节还是图片，用来造出不一样的。 */
export const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

export function upload(computer: Computer, image: BlobPart, thumbnail: BlobPart = PNG) {
  const form = new FormData()
  form.set('image', new File([image], '../../坏名字.png', { type: 'image/png' }))
  form.set('thumbnail', new File([thumbnail], 't.png'))
  form.set('width', '1')
  form.set('height', '1')
  return computer.fetch(paths.assets, { method: 'POST', body: form })
}

type HostOptions = Partial<
  Pick<
    ServerOptions,
    | 'versionEveryMs'
    | 'version'
    | 'install'
    | 'ways'
    | 'releasePatience'
    | 'backupDir'
    | 'backupCheckMs'
    | 'aiPatience'
    | 'feishuMs'
    | 'homeDir'
  >
>

export async function startHost(dataDir = temporaryDirectory(), options: HostOptions = {}) {
  const server = await startServer({
    version: '1.0.0',
    // 一定不能碰到这台电脑上真的配置。
    homeDir: temporaryDirectory(),
    ...options,
    dataDir,
    port: 0,
    hostname: '127.0.0.1',
    ownerKey: OWNER_KEY,
    upgradeKey: upgradeKeys.publicKey,
  })
  let closing: Promise<void> | undefined
  const close = () => (closing ??= server.close())
  later(close)

  const computer = () => new Computer(server.port)
  const owner = computer()
  const enter = () =>
    owner.call(api.owner, {
      body: { key: OWNER_KEY, deviceName: '主机', setup: { teamName: '青禾', name: '老张' } },
    })
  /** 请一个人加入，返回已经登录的电脑。 */
  const invite = async (name: string, role: Role) => {
    const { links } = await owner.call(api.createMember, { body: { name, role } })
    const member = computer()
    await member.call(api.join, { body: { code: links[0]!.split('#')[1]!, deviceName: `${name}的电脑` } })
    return member
  }
  return { ...server, dataDir, computer, owner, enter, invite, close }
}

/** 已经设置好团队、建好一个项目的主机。 */
export async function startTeam(options: HostOptions = {}) {
  const host = await startHost(undefined, options)
  await host.enter()
  const project = await host.owner.call(api.createProject, { body: { name: '线上出游' } })
  const write = (title: string, markdown?: string) =>
    host.owner.call(api.createScript, { body: { projectId: project.id, title, ...(markdown ? { markdown } : {}) } })
  return { ...host, project, write }
}
