# Task 9: 多人协作和保存

> 第 9 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 9 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 几台电脑同时改同一份剧本，内容自动合并并写进主机硬盘；主机被强制结束后再启动，大家写的都还在。主机可以用命令启动。

**怎么验证：** `pnpm test`，新增 20 条。

**Files:**

- Create: `apps/server/src/collab/collab.ts` — 多人协作：登录、只读、保存、重试、心跳
- Create: `apps/server/src/main.ts` — 命令行入口
- Modify: `apps/server/src/services.ts:1,5`
- Modify: `apps/server/src/server.ts:6,27,34,61,66,74`
- Modify: `apps/server/src/members/routes.ts:15,90,99`
- Modify: `apps/server/src/projects/routes.ts:17,57`
- Modify: `apps/server/src/scripts/routes.ts:58-66,125,130,142,195`
- Modify: `package.json:10`
- Test: `apps/server/test/peer.ts` — 模拟一个打开剧本的窗口
- Test: `apps/server/test/collab.test.ts` — 同时写、只读、停用、保存
- Test: `apps/server/test/retry.test.ts` — 保存失败后自动重试
- Test: `apps/server/test/restart.test.ts` — 强制结束和正常退出都不丢字

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/collab.ts
const BEAT_INTERVAL_MS = 3_000
const documentName: (scriptId: string) => string
const scriptIdOf: (name: string) => string | null
type ServerMessage =
  | { t: 'beat' }
  | { t: 'dirty'; rev: number }
  | { t: 'saved'; rev: number; at: string }
  | { t: 'save-failed'; reason: string }
  | { t: 'state'; canEdit: boolean; title: string; defaultTarget: number; version: string; format: number }
  | { t: 'gone' }
const serverMessageSchema: z.ZodType<ServerMessage>

// packages/contract/src/common.ts
const canEditScript: (role: Role, status: ScriptStatus) => boolean
type Role = 'admin' | 'editor' | 'viewer'
type ScriptStatus = 'draft' | 'review' | 'approved'

// packages/contract/src/routes.ts
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}
const api: Record<
  | 'owner'
  | 'createProject'
  | 'createScript'
  | 'script'
  | 'members'
  | 'updateMember'
  | 'trashScript'
  | 'updateScript'
  | 'copyScript',
  Route
>

// packages/script/src/outline.ts
function buildOutline(doc: PMNode, defaultTarget: number): Outline
interface Outline {
  segments: OutlineSegment[]
  /** 格数，不含「未分格」。 */
  segmentCount: number
  shotCount: number
  totalTenths: number
}
interface OutlineSegment {
  /** 第一个格之前的镜归到「未分格」，它没有编号。 */
  id: string | null
  title: string
  pos: number
  targetTenths: number
  totalTenths: number
  /** 没填时长的镜数。 */
  missing: number
  status: SegmentStatus
  shots: OutlineShot[]
}
interface OutlineShot extends ShotContent {
  /** 镜号，每格从 1 开始，由位置算出来，不存进文档。 */
  no: number
  /** 在编辑器文档里的位置。 */
  pos: number
  segmentIndex: number
}
type SegmentStatus = 'empty' | 'ok' | 'mismatch' | 'missing'
interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
}

// packages/script/src/ydoc.ts
const FORMAT_VERSION = 1
function readScriptDoc(ydoc: Y.Doc): PMNode
function repairIds(ydoc: Y.Doc): number
const contentOf: (ydoc: Y.Doc) => Y.XmlFragment

// apps/server/src/auth/secrets.ts
const newSecret: () => string

// apps/server/src/auth/session.ts
const isSameOrigin: (origin: string | null | undefined, host: string | null | undefined) => boolean
function sessionFrom(db: Db, cookieHeader: string | undefined | null): Promise<Session | null>
interface Session {
  user: User
  deviceId: string
}

// apps/server/src/db/open.ts
type Db = PrismaClient

// apps/server/src/errors.ts
const notFound: (what: string) => ApiError
class ApiError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string)
}

// apps/server/src/server.ts
function startServer(options: ServerOptions): Promise<{ port: number; hostId: string; close(): Promise<void> }>
interface ServerOptions {
  dataDir: string
  /** 0 表示随便挑一个空闲端口，测试用。 */
  port: number
  hostname?: string
  ownerKey: string
  version: string
}

// apps/server/test/harness.ts
class Computer {
  cookie: string
  readonly origin: string
  readonly call: <P extends ZodType, B extends ZodType, R extends ZodType>(
    route: Route<P, B, R>,
    ...[input]: Args<Input<P, B>>
  ) => Promise<output<R>>
  constructor(port: number)
  fetch(path: string, init: RequestInit = {}): Promise<Response>
}
function onDisk(dataDir: string, scriptId: string): { doc: Y.Doc; shotCount: number }
function startTeam(): Promise<{
  port: number
  dataDir: string
  computer(): Computer
  owner: Computer
  enter(): Promise<Me>
  invite(name: string, role: Role): Promise<Computer>
  project: Project
  write(title: string, markdown?: string): Promise<Script>
}>
function tamper(dataDir: string, sql: string, ...values: unknown[]): void
const OWNER_KEY = 'test-owner-key'

// apps/server/test/temporary.ts
const later: (cleanup: () => Promise<unknown> | void) => undefined
function temporaryDirectory(): string
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/server/src/services.ts
interface Services {
  db: Db
  collab: Collab
  /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
  ownerKey: string
  hostId: string
  version: string
  port: () => number
}
```

- 协作服务在 `paths.collab` 上，每份剧本一个协作文档，名字用 `documentName(scriptId)`；通知格式见 `packages/contract` 的 `serverMessageSchema`。
- 命令：`pnpm start` 启动主机；`pnpm dev:host` 开发时用，改代码自动重启。

---

- [x] **Step 1: 写测试**

`peer.ts` 模拟一个打开剧本的窗口。`restart.test.ts` 用命令行启动主机，再强制结束它。

新建 `apps/server/test/peer.ts`：

```ts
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
```

新建 `apps/server/test/collab.test.ts`：

```ts
import { api, paths } from '@juben/contract'
import { contentOf, readScriptDoc } from '@juben/script'
import { expect, it } from 'vitest'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import { onDisk, startTeam, tamper } from './harness.ts'
import type { Peer } from './peer.ts'
import { open, textOf, until } from './peer.ts'

const SHOTS = '## A · 室内\n\n**1（2.0s）** 门开了。\n\n**2（3.0s）** 他走出来。'

const shot = (peer: Peer, index: number) => contentOf(peer.doc).get(index) as Y.XmlElement
const field = (peer: Peer, index: number) => shot(peer, index).get(0) as Y.XmlElement
const same = (a: Peer, b: Peer) => until(() => a.text === b.text, '两边内容一致')

it('两个人同时在同一镜里各写 200 字，一个字都不少', async () => {
  const { owner, invite, write, dataDir } = await startTeam()
  const script = await write('同写', SHOTS)
  const a = await open(owner, script.id).ready()
  const b = await open(await invite('小林', 'editor'), script.id).ready()
  for (let i = 0; i < 200; i++) {
    ;(field(a, 1).get(0) as Y.XmlText).insert(i, '甲')
    ;(field(b, 1).get(0) as Y.XmlText).insert(field(b, 1).get(0).length, '乙')
    if (i % 20 === 0) await new Promise((done) => setTimeout(done, 5))
  }
  await a.saved()
  await b.saved()
  await same(a, b)
  expect(a.text.match(/甲/g)).toHaveLength(200)
  expect(a.text.match(/乙/g)).toHaveLength(200)
  expect(textOf(onDisk(dataDir, script.id).doc)).toBe(a.text)
  b.type(1, '最后一笔')
  await b.saved()
  expect(await owner.call(api.script, { params: { id: script.id } })).toMatchObject({ updatedBy: '小林' })
})

it('一个人改景别，一个人改时长，两处都保留', async () => {
  const { owner, write } = await startTeam()
  const script = await write('两处', SHOTS)
  const [a, b] = [await open(owner, script.id).ready(), await open(owner, script.id).ready()]
  shot(a, 1).setAttribute('size', '特写')
  shot(b, 1).setAttribute('seconds', 4.5 as unknown as string)
  await until(
    () => shot(a, 1).getAttribute('seconds') !== '2' && shot(b, 1).getAttribute('size') === '特写',
    '互相收到',
  )
  expect(shot(a, 1).getAttributes()).toMatchObject({ size: '特写', seconds: 4.5 })
  expect(shot(b, 1).getAttributes()).toMatchObject({ size: '特写', seconds: 4.5 })
})

it('说「已保存」时，内容和镜数都已经在硬盘上', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('保存', SHOTS)
  const peer = await open(owner, script.id).ready()
  expect(peer.last('saved')).toBeDefined()
  peer.doc.transact(() => {
    const copy = shot(peer, 2).clone()
    contentOf(peer.doc).push([copy])
  })
  await until(() => peer.last('dirty') !== undefined, '提示有未保存的改动')
  await peer.saved()
  expect(onDisk(dataDir, script.id).shotCount).toBe(3)
})

it('保存时给重复的编号换新，开着的窗口同步更新', async () => {
  const { owner, write } = await startTeam()
  const script = await write('重复', SHOTS)
  const [a, b] = [await open(owner, script.id).ready(), await open(owner, script.id).ready()]
  const ids = (peer: Peer) => [1, 2, 3].map((index) => shot(peer, index).getAttribute('id'))
  const first = shot(a, 1).getAttribute('id')
  contentOf(a.doc).push([shot(a, 1).clone()])
  await same(a, b)
  expect(new Set(ids(b)).size).toBe(2)
  await a.saved()
  // 主机转发改动比「已保存」通知晚一点点。
  await until(() => new Set(ids(b)).size === 3, '重复的编号换新')
  expect(ids(b)[0]).toBe(first)
})

it('写不进硬盘时说明原因，恢复后自动补存', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('故障', SHOTS)
  const peer = await open(owner, script.id).ready()
  tamper(dataDir, "CREATE TRIGGER broken BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, 'broken'); END")
  peer.type(2, '第一次')
  await until(() => peer.last('save-failed') !== undefined, '提示保存失败')
  expect(peer.last('save-failed')!.reason).toBe('写入主机硬盘失败')
  tamper(dataDir, 'DROP TRIGGER broken')
  peer.type(2, '第二次')
  await until(() => peer.messages.at(-1)!.t === 'saved', '补存成功')
  expect(textOf(onDisk(dataDir, script.id).doc)).toContain('第一次第二次')
})

it('只读身份绕过页面直接发改动，主机拒收', async () => {
  const { owner, invite, write } = await startTeam()
  const script = await write('只读', SHOTS)
  const reader = await open(owner, script.id).ready()
  const viewer = await open(await invite('阿青', 'viewer'), script.id).ready()
  expect(viewer.last('state')!.canEdit).toBe(false)
  viewer.type(2, '偷偷改')
  await new Promise((done) => setTimeout(done, 300))
  expect(reader.text).not.toContain('偷偷改')
})

it('改身份立即生效，不用重新登录', async () => {
  const { owner, invite, write } = await startTeam()
  const script = await write('身份', SHOTS)
  const watcher = await open(owner, script.id).ready()
  const lin = await open(await invite('小林', 'editor'), script.id).ready()
  const id = (await owner.call(api.members)).find((member) => member.name === '小林')!.id
  const change = (role: 'viewer' | 'editor') => owner.call(api.updateMember, { params: { id }, body: { role } })

  await change('viewer')
  await until(() => lin.last('state')!.canEdit === false, '变成只读')
  lin.type(2, '降级后')
  await new Promise((done) => setTimeout(done, 200))
  expect(watcher.text).not.toContain('降级后')

  await change('editor')
  await until(() => lin.last('state')!.canEdit === true, '恢复编辑')
  expect(lin.closes).toEqual([])
})

it('剧本删到回收站后，开着的窗口立刻知道，也不能再打开', async () => {
  const { owner, write } = await startTeam()
  const script = await write('要删的')
  const peer = await open(owner, script.id).ready()
  await owner.call(api.trashScript, { params: { id: script.id } })
  await until(() => peer.last('gone') !== undefined, '收到删除通知')
  const late = open(owner, script.id)
  await until(() => late.failure !== null, '打不开')
  expect(late.failure).toBe('gone')
})

it('改名、改目标时长，正开着的人马上看到', async () => {
  const { owner, write } = await startTeam()
  const script = await write('旧名')
  const peer = await open(owner, script.id).ready()
  await owner.call(api.updateScript, { params: { id: script.id }, body: { title: '新名', defaultTarget: 12 } })
  expect(peer.last('state')).toMatchObject({ title: '新名', defaultTarget: 12, canEdit: true })
})

it('已批准的剧本，管理员打开也只能看', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('定稿')
  tamper(dataDir, "UPDATE scripts SET status = 'approved' WHERE id = ?", script.id)
  expect((await open(owner, script.id).ready()).last('state')).toMatchObject({ canEdit: false })
})

it('复制时，刚改还没保存的内容也算', async () => {
  const { owner, write, dataDir } = await startTeam()
  const script = await write('原本', SHOTS)
  const peer = await open(owner, script.id).ready()
  peer.type(2, '刚写的')
  await until(() => !peer.provider.hasUnsyncedChanges, '改动送到主机')
  const copy = await owner.call(api.copyScript, { params: { id: script.id } })
  expect(textOf(onDisk(dataDir, copy.id).doc)).toContain('他走出来。刚写的')
})

it('停用后立即断开，也连不回来', async () => {
  const { owner, invite, write } = await startTeam()
  const script = await write('停用', SHOTS)
  const lin = await open(await invite('小林', 'editor'), script.id).ready()
  const id = (await owner.call(api.members)).find((member) => member.name === '小林')!.id
  await owner.call(api.updateMember, { params: { id }, body: { disabled: true } })
  await until(() => lin.closes.length >= 2, '断开后又重连失败')
  expect(lin.closes[0]).toBe(1008)
  expect(lin.provider.isSynced).toBe(false)
})

it('没登录、来源不对、地址不对，都连不上', async () => {
  const { owner, port } = await startTeam()
  const status = (path: string, headers: Record<string, string>) =>
    new Promise((done) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers })
      socket.on('unexpected-response', (_request, response) => done(response.statusCode))
      socket.on('open', () => done('连上了'))
      socket.on('error', () => {})
    })
  const { origin, cookie } = owner
  expect(await status(paths.collab, { origin })).toBe(401)
  expect(await status(paths.collab, { origin: 'http://evil.example', cookie })).toBe(403)
  expect(await status(paths.collab, { cookie })).toBe(403)
  expect(await status('/other', { origin, cookie })).toBe(404)
})

it('一份剧本坏了只影响它自己', async () => {
  const { owner, write, dataDir } = await startTeam()
  const [bad, good] = [await write('坏的', SHOTS), await write('好的', SHOTS)]
  tamper(dataDir, 'UPDATE script_docs SET state = ? WHERE script_id = ?', Buffer.from([1, 2, 3, 255]), bad.id)
  const broken = open(owner, bad.id)
  await until(() => broken.failure !== null, '提示读取失败')
  expect(broken.failure).toBe('broken')
  const missing = open(owner, '0123456789abcdef')
  await until(() => missing.failure !== null, '提示已删除')
  expect(missing.failure).toBe('gone')
  expect(readScriptDoc((await open(owner, good.id).ready()).doc).childCount).toBe(3)
})

it('格式号比主机低的旧页面只能读', async () => {
  const { owner, write } = await startTeam()
  const script = await write('旧页面', SHOTS)
  const old = await open(owner, script.id, 0).ready()
  expect(old.last('state')).toMatchObject({ canEdit: false, version: '1.0.0', format: 1 })
})

it('没人改动时，主机也按时发心跳', async () => {
  const { owner, write } = await startTeam()
  const peer = await open(owner, (await write('心跳')).id).ready()
  await until(() => peer.last('beat') !== undefined, '收到心跳', 4_000)
})
```

新建 `apps/server/test/retry.test.ts`：

```ts
import { expect, it } from 'vitest'
import { onDisk, startTeam, tamper } from './harness.ts'
import { open, textOf, until } from './peer.ts'
import { later } from './temporary.ts'

// 单独放一个文件，和其他测试同时跑：这里要真的等满 10 秒。
it('写不进硬盘时，没有人再改动也会每 10 秒自动重试', async () => {
  const { owner, write, dataDir } = await startTeam()
  const [script, busy] = [await write('故障'), await write('另一份一直在改')]
  const peer = await open(owner, script.id).ready()
  const other = await open(owner, busy.id).ready()
  tamper(dataDir, "CREATE TRIGGER broken BEFORE UPDATE ON script_docs BEGIN SELECT RAISE(ABORT, 'broken'); END")
  peer.type(0, '只写一次')
  await until(() => peer.last('save-failed') !== undefined, '提示保存失败')
  // 另一份剧本不停地改、不停地失败，不能耽误这一份重试。
  const typing = setInterval(() => other.type(0, '改'), 500)
  later(() => clearInterval(typing))
  await until(() => other.messages.filter(({ t }) => t === 'save-failed').length >= 2, '另一份也失败', 8_000)
  tamper(dataDir, 'DROP TRIGGER broken')
  await until(() => peer.messages.at(-1)!.t === 'saved', '自动补存', 9_000)
  expect(textOf(onDisk(dataDir, script.id).doc)).toContain('只写一次')
}, 20_000)
```

新建 `apps/server/test/restart.test.ts`：

```ts
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { api } from '@juben/contract'
import { expect, it } from 'vitest'
import { Computer, onDisk, OWNER_KEY } from './harness.ts'
import { open, textOf, until } from './peer.ts'
import { later, temporaryDirectory } from './temporary.ts'

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url))

/** 像真的使用时那样，用命令行启动主机。 */
async function launch(dataDir: string, port: number) {
  const child = spawn(process.execPath, [MAIN, '--data', dataDir, '--port', String(port), '--owner-key', OWNER_KEY])
  later(() => void child.kill('SIGKILL'))
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  const exited = once(child, 'exit')
  await until(() => output.includes('/owner#') || child.exitCode !== null, '主机启动', 10_000)
  return { child, exited, output: () => output, port: Number(/127\.0\.0\.1:(\d+)/.exec(output)?.[1]) }
}

async function prepare() {
  const dataDir = temporaryDirectory()
  const host = await launch(dataDir, 0)
  const owner = new Computer(host.port)
  await owner.call(api.owner, {
    body: { key: OWNER_KEY, deviceName: '主机', setup: { teamName: '青禾', name: '老张' } },
  })
  const project = await owner.call(api.createProject, { body: { name: '出游' } })
  const script = await owner.call(api.createScript, { body: { projectId: project.id, title: '重启' } })
  return { dataDir, host, owner, peer: await open(owner, script.id).ready(), script }
}

it('强制结束主机再启动，页面自动连回来，没存进硬盘的内容也补上', async () => {
  const { dataDir, host, owner, peer, script } = await prepare()
  peer.type(0, '已经存好的。')
  await peer.saved()
  peer.type(0, '刚写还没存的。')
  host.child.kill('SIGKILL')
  await host.exited
  peer.type(0, '断线时写的。')
  await launch(dataDir, host.port)
  await until(
    () => peer.closes.length > 0 && peer.provider.synced && !peer.provider.hasUnsyncedChanges,
    '重新连上',
    10_000,
  )
  const fresh = await open(owner, script.id).ready()
  expect(fresh.text).toBe(peer.text)
  expect(fresh.text).toContain('已经存好的。刚写还没存的。断线时写的。')
}, 30_000)

// Windows 没有「请退出」这种信号，只能直接结束程序。安装包里由窗口关闭来触发，第三份计划另测。
it.skipIf(process.platform === 'win32')(
  '正常退出前先存好最后写的内容',
  async () => {
    const { dataDir, host, peer, script } = await prepare()
    peer.type(0, '最后一句。')
    await until(() => !peer.provider.hasUnsyncedChanges, '送到主机')
    host.child.kill('SIGTERM')
    const [code] = await host.exited
    expect(code).toBe(0)
    // 直接看硬盘。窗口还开着，重新启动主机的话它会把内容补送一遍，就看不出有没有存了。
    expect(textOf(onDisk(dataDir, script.id).doc)).toContain('最后一句。')
  },
  30_000,
)

it('端口被占用时说明原因并退出', async () => {
  const { host } = await prepare()
  const second = await launch(temporaryDirectory(), host.port)
  expect((await second.exited)[0]).toBe(1)
  expect(second.output()).toContain(`端口 ${host.port} 被别的程序占用了`)
}, 30_000)
```

- [x] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run apps/server/test/collab.test.ts --bail 1
```

预期：失败，`1 failed`，因为主机还没有协作服务。加了 `--bail 1`，第一条不通过就停。

- [x] **Step 3: 写协作服务**

用 Hocuspocus，这几处和它的默认做法不同：

- **只读立即生效**：直接改现有连接的只读标记，再通知页面。不能靠断开连接来实现，因为主机断开单个剧本的连接后，页面不会自动重新登录。
- **保存失败自己重试**：它自带的重试只管已经没人开着的剧本，还有人开着的也要重试。
- **写进硬盘才算保存**：数据库写成功后才发「已保存」，发的是第几次改动，页面据此判断自己的改动存进去没有。
- **每 3 秒发一次心跳**：页面 8 秒没收到任何消息就算断线。

新建 `apps/server/src/collab/collab.ts`：

```ts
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
```

- [x] **Step 4: 接到主机上**

关闭主机时先存好没存的内容，再关数据库。

修改 `apps/server/src/services.ts`：

```diff
--- a/apps/server/src/services.ts
+++ b/apps/server/src/services.ts
@@ -1,8 +1,10 @@
+import type { Collab } from './collab/collab.ts'
 import type { Db } from './db/open.ts'
 
 /** 各个接口共用的东西，启动时组装一次。 */
 export interface Services {
   db: Db
+  collab: Collab
   /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
   ownerKey: string
   hostId: string
```

修改 `apps/server/src/server.ts`：

```diff
--- a/apps/server/src/server.ts
+++ b/apps/server/src/server.ts
@@ -4,6 +4,7 @@
 import { newId } from '@juben/script'
 import { Hono } from 'hono'
 import { authRoutes } from './auth/routes.ts'
+import { Collab } from './collab/collab.ts'
 import { openDatabase } from './db/open.ts'
 import { guard, handleErrors } from './http.ts'
 import type { Env } from './http.ts'
@@ -25,6 +26,7 @@
 export async function startServer(options: ServerOptions) {
   const database = await openDatabase(options.dataDir)
   const { db } = database
+  const collab = new Collab(db, options.version)
   try {
     const hostId = (await readSetting(db, SETTINGS.hostId)) ?? newId()
     await writeSetting(db, SETTINGS.hostId, hostId)
@@ -32,6 +34,7 @@
     let port = options.port
     const services: Services = {
       db,
+      collab,
       ownerKey: options.ownerKey,
       hostId,
       version: options.version,
@@ -59,11 +62,13 @@
       }) as Server
       listening.once('error', fail)
     })
+    collab.attach(server)
 
     return {
       port,
       hostId,
       async close() {
+        await collab.close()
         await new Promise((done) => {
           server.close(done)
           server.closeAllConnections()
@@ -72,6 +77,7 @@
       },
     }
   } catch (error) {
+    await collab.close()
     await database.close()
     throw error
   }
```

- [x] **Step 5: 让其他接口通知协作服务**

停用、改身份、改名、删除后，正开着剧本的人立即生效。复制和导出改成读内存里的内容，刚写的字也在里面。

修改 `apps/server/src/members/routes.ts`：

```diff
--- a/apps/server/src/members/routes.ts
+++ b/apps/server/src/members/routes.ts
@@ -13,7 +13,7 @@
 const INVITE_DAYS = 7
 const ok = { ok: true } as const
 
-export function memberRoutes(app: App, { db, port }: Services): void {
+export function memberRoutes(app: App, { db, collab, port }: Services): void {
   async function invite(userId: string): Promise<Invite> {
     const code = newSecret()
     const now = new Date()
@@ -88,6 +88,8 @@
         await tx.invite.deleteMany({ where: { userId: user.id, usedAt: null } })
       }
     })
+    if (disabled) collab.signOut((session) => session.user.id === user.id)
+    else await collab.refresh()
     return ok
   })
 
@@ -97,6 +99,7 @@
       data: { revokedAt: new Date() },
     })
     if (revoked.count === 0) throw notFound('这台电脑')
+    collab.signOut((session) => session.deviceId === params.id)
     return ok
   })
 }
```

修改 `apps/server/src/projects/routes.ts`：

```diff
--- a/apps/server/src/projects/routes.ts
+++ b/apps/server/src/projects/routes.ts
@@ -15,7 +15,7 @@
   return project
 }
 
-export function projectRoutes(app: App, { db }: Services): void {
+export function projectRoutes(app: App, { db, collab }: Services): void {
   mount(app, api.projects, async () => {
     const projects = await db.project.findMany({
       where: { deletedAt: null },
@@ -55,6 +55,7 @@
     })
     if (approved > 0) throw new ApiError('conflict', `里面有 ${approved} 份已批准的剧本，要先退回草稿才能删除`)
     await db.project.update({ where: { id: params.id }, data: { deletedAt: new Date() } })
+    await collab.refresh()
     return ok
   })
 }
```

修改 `apps/server/src/scripts/routes.ts`：

```diff
--- a/apps/server/src/scripts/routes.ts
+++ b/apps/server/src/scripts/routes.ts
@@ -55,15 +55,7 @@
   ...(node.content ? { content: node.content.map(withoutIds) } : {}),
 })
 
-export function scriptRoutes(app: App, { db }: Services): void {
-  /** 剧本现在的内容。 */
-  async function read(scriptId: string): Promise<Y.Doc> {
-    const { state } = await db.scriptDoc.findUniqueOrThrow({ where: { scriptId } })
-    const ydoc = new Y.Doc()
-    Y.applyUpdate(ydoc, state)
-    return ydoc
-  }
-
+export function scriptRoutes(app: App, { db, collab }: Services): void {
   async function create(
     user: User,
     input: { projectId: string; title: string; defaultTarget: number; doc: JSONContent },
@@ -123,12 +115,13 @@
       data: { ...body, updatedAt: new Date(), updatedById: session.user.id },
       include: withEditor,
     })
+    await collab.refresh()
     return toView(script)
   })
 
   mount(app, api.copyScript, async ({ params, session }) => {
     const source = await requireScript(db, params.id)
-    const doc = withoutIds(readScriptDoc(await read(source.id)).toJSON() as JSONContent)
+    const doc = withoutIds(readScriptDoc(await collab.read(source.id)).toJSON() as JSONContent)
     return create(session.user, {
       projectId: source.projectId,
       title: `${source.title} 副本`,
@@ -140,6 +133,7 @@
   mount(app, api.trashScript, async ({ params }) => {
     assertDraft(await requireScript(db, params.id), '删除')
     await db.script.update({ where: { id: params.id }, data: { deletedAt: new Date() } })
+    await collab.refresh()
     return ok
   })
 
@@ -193,7 +187,7 @@
     const id = idSchema.safeParse(c.req.param('id'))
     if (!id.success) throw notFound('剧本')
     const script = await requireScript(db, id.data)
-    const outline = buildOutline(readScriptDoc(await read(script.id)), script.defaultTarget)
+    const outline = buildOutline(readScriptDoc(await collab.read(script.id)), script.defaultTarget)
     const workbook = await buildWorkbook(script.title, outline)
     return c.body(new Uint8Array(workbook), 200, {
       'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
```

- [x] **Step 6: 写命令行入口**

端口被占用时说明原因并退出，不自动换端口，因为成员已经记住了地址。

新建 `apps/server/src/main.ts`：

```ts
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { newSecret } from './auth/secrets.ts'
import { startServer } from './server.ts'

const { values } = parseArgs({
  options: {
    data: { type: 'string', default: join(homedir(), 'juben') },
    port: { type: 'string', default: '5190' },
    'owner-key': { type: 'string', default: newSecret() },
  },
})
const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
  version: string
}

try {
  const server = await startServer({
    dataDir: values.data,
    port: Number(values.port),
    ownerKey: values['owner-key'],
    version,
  })
  console.log(`主机已启动，数据在 ${values.data}`)
  console.log(`在这台电脑上打开：http://127.0.0.1:${server.port}/owner#${values['owner-key']}`)
  console.log('同事加入：打开上面的链接后，在「成员」页生成邀请链接')

  let closing = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      if (closing) return
      closing = true
      console.log('正在保存并退出……')
      void server.close().then(() => process.exit(0))
    })
  }
} catch (error) {
  const failure = error as NodeJS.ErrnoException
  console.error(
    failure.code === 'EADDRINUSE'
      ? `端口 ${values.port} 被别的程序占用了，请关掉它，或用 --port 换一个`
      : `主机启动失败：${failure.message}`,
  )
  process.exit(1)
}
```

修改 `package.json`：

```diff
--- a/package.json
+++ b/package.json
@@ -8,6 +8,8 @@
     "node": ">=24.0.0"
   },
   "scripts": {
+    "dev:host": "node --watch apps/server/src/main.ts --data .data --owner-key dev",
+    "start": "node apps/server/src/main.ts",
     "db:generate": "pnpm --filter @juben/server exec prisma generate",
     "typecheck": "pnpm -r --parallel exec tsc -p .",
     "lint": "eslint . && prettier --check .",
```

- [x] **Step 7: 运行，确认通过**

运行：

```bash
pnpm vitest run apps/server/test/collab.test.ts apps/server/test/retry.test.ts apps/server/test/restart.test.ts
```

预期：通过，显示 `Tests 20 passed (20)`。约 20 秒，其中一条要等 10 秒后的自动重试。

- [x] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(server): 多人协作、保存和自动重试"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
