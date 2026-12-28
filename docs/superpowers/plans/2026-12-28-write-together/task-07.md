# Task 7: 登录、邀请和成员

> 第 7 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 7 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 主机能启动。第一位管理员设置团队，生成邀请码；同事用邀请码加入后自动登录；能改身份、停用、让某台电脑退出。

**怎么验证：** `pnpm test`，新增 9 条，都通过真实网络请求访问一台真的主机。

**Files:**

- Create: `apps/server/src/errors.ts` — 能直接给用户看的错误
- Create: `apps/server/src/auth/secrets.ts` — 随机密钥和摘要
- Create: `apps/server/src/auth/session.ts` — 从 cookie 认出是谁、哪台电脑
- Create: `apps/server/src/services.ts` — 各接口共用的东西，主机的几项设置
- Create: `apps/server/src/http.ts` — 按约定注册接口：核对来源和身份、校验、统一错误格式
- Create: `apps/server/src/auth/routes.ts` — 首次设置、用邀请码加入、我是谁
- Create: `apps/server/src/members/addresses.ts` — 这台主机的内网地址
- Create: `apps/server/src/members/colors.ts` — 每个人的颜色
- Create: `apps/server/src/members/routes.ts` — 成员、邀请、停用、让某台电脑退出
- Create: `apps/server/src/server.ts` — 把各部分装在一起，启动和关闭主机
- Test: `apps/server/test/harness.ts` — 启动真实主机，用几台「电脑」访问它
- Test: `apps/server/test/members.test.ts` — 设置、邀请、身份、停用、伪造请求

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/client.ts
const createClient: (
  send: Send,
) => <P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  route: Route<P, B, R>,
  ...[input]: Args<Input<P, B>>
) => Promise<z.output<R>>
type Input<P extends z.ZodType, B extends z.ZodType> = Field<'params', z.input<P>> & Field<'body', z.input<B>>
type Args<I> = Empty extends I ? [input?: I] : [input: I]
type Send = (path: string, init: RequestInit) => Promise<Response>
type Empty = Record<never, never>
type Field<K extends string, V> = Empty extends V ? { [key in K]?: V } : { [key in K]: V }

// packages/contract/src/common.ts
type ErrorCode = keyof typeof ERROR_STATUS
const ERROR_STATUS = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  invite_expired: 410,
  too_large: 413,
  unsupported: 415,
  internal: 500,
} as const
type Role = 'admin' | 'editor' | 'viewer'

// packages/contract/src/routes.ts
interface Route<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType> {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  /** public 不用登录；viewer 表示登录就行；editor、admin 表示至少要这个身份。 */
  access: 'public' | 'viewer' | 'editor' | 'admin'
  params: P
  body: B
  response: R
}
const api: Record<
  'owner' | 'members' | 'createMember' | 'me' | 'join' | 'inviteMember' | 'updateMember' | 'revokeDevice',
  Route
>
type Me = {
  user: { id: string; name: string; color: string; role: 'admin' | 'editor' | 'viewer' }
  teamName: string
  version: string
}
type Invite = { links: string[]; expiresAt: string }
const healthSchema = z.object({ hostId: z.string(), teamName: z.string().nullable(), version: z.string() })
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}

// packages/script/src/ids.ts
function newId(): string

// apps/server/src/db/open.ts
type Db = PrismaClient
function openDatabase(directory: string, migrations = MIGRATIONS): Promise<{ db: Db; close(): Promise<void> }>

// apps/server/test/temporary.ts
const later: (cleanup: () => Promise<unknown> | void) => undefined
function temporaryDirectory(): string
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/server/src/auth/secrets.ts
const newSecret: () => string

// apps/server/src/auth/session.ts
interface Session {
  user: User
  deviceId: string
}
function sessionFrom(db: Db, cookieHeader: string | undefined | null): Promise<Session | null>
const isSameOrigin: (origin: string | null | undefined, host: string | null | undefined) => boolean

// apps/server/src/errors.ts
class ApiError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string)
}
const notFound: (what: string) => ApiError

// apps/server/src/http.ts
type App = Hono<Env>
function requireRole(session: Session | null, role: Role): Session
function mount<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  app: App,
  route: Route<P, B, R>,
  handler: (input: Input<P, B> & { session: Session }) => Promise<z.input<R>>,
): void
interface Input<P extends z.ZodType, B extends z.ZodType> {
  params: z.output<P>
  body: z.output<B>
  c: Context<Env>
}
type Env = { Variables: { session: Session | null } }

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

// apps/server/src/services.ts
interface Services {
  db: Db
  /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
  ownerKey: string
  hostId: string
  version: string
  port: () => number
}

// apps/server/test/harness.ts
const OWNER_KEY = 'test-owner-key'
function tamper(dataDir: string, sql: string, ...values: unknown[]): void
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
```

---

- [ ] **Step 1: 写测试**

`harness.ts` 启动真实的主机，每个 `Computer` 是一台有自己 cookie 的电脑。

新建 `apps/server/test/harness.ts`：

```ts
import { join } from 'node:path'
import { api, createClient } from '@juben/contract'
import type { Role } from '@juben/contract'
import Database from 'better-sqlite3'
import { startServer } from '../src/server.ts'
import { later, temporaryDirectory } from './temporary.ts'

export const OWNER_KEY = 'test-owner-key'

/** 直接改数据库文件，用来造出正常操作做不出来的情况：过期、已批准、硬盘故障、数据损坏。 */
export function tamper(dataDir: string, sql: string, ...values: unknown[]): void {
  const db = new Database(join(dataDir, 'juben.db'))
  db.prepare(sql).run(...values)
  db.close()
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

export async function startHost(dataDir = temporaryDirectory()) {
  const server = await startServer({
    dataDir,
    port: 0,
    hostname: '127.0.0.1',
    ownerKey: OWNER_KEY,
    version: '1.0.0',
  })
  later(() => server.close())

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
  return { port: server.port, dataDir, computer, owner, enter, invite }
}
```

新建 `apps/server/test/members.test.ts`：

```ts
import { api } from '@juben/contract'
import { expect, it } from 'vitest'
import { OWNER_KEY, startHost, tamper } from './harness.ts'

const deviceName = '电脑'
const codeOf = (invite: { links: string[] }) => invite.links[0]!.split('#')[1]!

it('没设置过的主机要先填团队名和名字，设置后就是第一位管理员', async () => {
  const { owner, enter } = await startHost()
  const health = async () => (await (await owner.fetch('/health')).json()) as { teamName: string | null }
  expect((await health()).teamName).toBeNull()
  await expect(owner.call(api.owner, { body: { key: OWNER_KEY, deviceName } })).rejects.toMatchObject({
    code: 'invalid',
  })
  expect(await enter()).toMatchObject({ teamName: '青禾', user: { name: '老张', role: 'admin' } })
  expect((await health()).teamName).toBe('青禾')
})

it('本机链接不对就进不去；设置过之后再打开，仍是第一位管理员，也不会多出电脑', async () => {
  const { owner, enter, computer } = await startHost()
  await expect(owner.call(api.owner, { body: { key: 'x', deviceName } })).rejects.toMatchObject({ code: 'forbidden' })
  await enter()
  await owner.call(api.owner, { body: { key: OWNER_KEY, deviceName } })
  const again = await computer().call(api.owner, {
    body: { key: OWNER_KEY, deviceName, setup: { teamName: '别的', name: '别人' } },
  })
  expect(again).toMatchObject({ teamName: '青禾', user: { name: '老张' } })
  const [me] = await owner.call(api.members)
  expect(me).toMatchObject({ isOwner: true, devices: [{ name: '电脑' }, { name: '主机' }] })
})

it('邀请码只能用一次，加入后自动登录', async () => {
  const { owner, enter, computer } = await startHost()
  await enter()
  const code = codeOf(await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } }))
  const lin = computer()
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })
  await lin.call(api.join, { body: { code, deviceName } })
  expect((await lin.call(api.me)).user).toMatchObject({ name: '小林', role: 'editor' })
  await expect(computer().call(api.join, { body: { code, deviceName } })).rejects.toMatchObject({
    code: 'invite_expired',
    message: '这个邀请码已经用过了，请管理员再发一个',
  })
})

it('邀请码七天内有效，过期后说明原因', async () => {
  const { owner, enter, computer, dataDir } = await startHost()
  await enter()
  const invite = await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } })
  expect((Date.parse(invite.expiresAt) - Date.now()) / 86_400_000).toBeCloseTo(7, 2)
  tamper(dataDir, 'UPDATE invites SET expires_at = created_at')
  await expect(computer().call(api.join, { body: { code: codeOf(invite), deviceName } })).rejects.toMatchObject({
    code: 'invite_expired',
    message: '这个邀请码过期了，请管理员再发一个',
  })
})

it('两台电脑同时用一个邀请码，只有一台能加入', async () => {
  const { owner, enter, computer } = await startHost()
  await enter()
  const code = codeOf(await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } }))
  const results = await Promise.allSettled(
    [1, 2, 3].map(() => computer().call(api.join, { body: { code, deviceName } })),
  )
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
})

it('再发一个邀请码，之前没用的就作废', async () => {
  const { owner, enter, computer } = await startHost()
  await enter()
  const first = codeOf(await owner.call(api.createMember, { body: { name: '小林', role: 'editor' } }))
  const lin = (await owner.call(api.members)).find((member) => member.name === '小林')!
  const second = codeOf(await owner.call(api.inviteMember, { params: { id: lin.id } }))
  await expect(computer().call(api.join, { body: { code: first, deviceName } })).rejects.toMatchObject({
    code: 'not_found',
  })
  await computer().call(api.join, { body: { code: second, deviceName } })
})

it('只有管理员能管理成员，第一位管理员不能停用或降级', async () => {
  const { owner, enter, invite } = await startHost()
  const me = await enter()
  const editor = await invite('小林', 'editor')
  await expect(editor.call(api.members)).rejects.toMatchObject({ code: 'forbidden' })
  const admin = await invite('阿青', 'admin')
  for (const body of [{ disabled: true }, { role: 'viewer' as const }]) {
    await expect(admin.call(api.updateMember, { params: { id: me.user.id }, body })).rejects.toMatchObject({
      code: 'conflict',
    })
  }
  expect((await owner.call(api.me)).user.role).toBe('admin')
})

it('停用后所有电脑都退出，恢复后要重新邀请；也能只让一台电脑退出', async () => {
  const { owner, enter, invite } = await startHost()
  await enter()
  const lin = await invite('小林', 'editor')
  const member = async () => (await owner.call(api.members)).find((item) => item.name === '小林')!
  const { id, devices } = await member()
  await owner.call(api.revokeDevice, { params: { id: devices[0]!.id } })
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })

  const code = codeOf(await owner.call(api.inviteMember, { params: { id } }))
  await lin.call(api.join, { body: { code, deviceName } })
  await owner.call(api.updateMember, { params: { id }, body: { disabled: true } })
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })
  await owner.call(api.updateMember, { params: { id }, body: { disabled: false } })
  await expect(lin.call(api.me)).rejects.toMatchObject({ code: 'unauthorized' })
  expect(await member()).toMatchObject({ disabled: false, devices: [] })
})

it('别的网站发来的修改请求会被拒绝', async () => {
  const { owner, enter } = await startHost()
  await enter()
  const forged = await owner.fetch('/api/members', {
    method: 'POST',
    headers: { origin: 'http://evil.example', 'content-type': 'application/json' },
    body: JSON.stringify({ name: '假的', role: 'admin' }),
  })
  expect(forged.status).toBe(403)
  expect(await owner.call(api.members)).toHaveLength(1)
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run apps/server/test/members.test.ts
```

预期：失败，提示 `Cannot find module '../src/server.ts'`。

- [ ] **Step 3: 写错误、密钥和登录**

登录密钥是随机数，放在页面脚本读不到的 cookie 里，数据库只存摘要。

新建 `apps/server/src/errors.ts`：

```ts
import type { ErrorCode } from '@juben/contract'

/** 可以直接告诉用户的错误。其他错误一律显示「主机出错了」，细节只写日志。 */
export class ApiError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const notFound = (what: string) => new ApiError('not_found', `${what}不存在，可能已经被删除`)
```

新建 `apps/server/src/auth/secrets.ts`：

```ts
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/** 192 位随机数，登录密钥和邀请码都用它。 */
export const newSecret = (): string => randomBytes(24).toString('base64url')

/** 数据库里只存摘要，拿到数据库也登录不了。 */
export const digest = (secret: string): string => createHash('sha256').update(secret).digest('hex')

export const sameSecret = (a: string, b: string): boolean =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
```

新建 `apps/server/src/auth/session.ts`：

```ts
import { parse } from 'hono/utils/cookie'
import type { Db } from '../db/open.ts'
import type { User } from '../db/generated/client.ts'
import { digest } from './secrets.ts'

export const COOKIE = 'juben_key'
/** 浏览器允许的最长时间。每次打开应用都会重新计时。 */
export const COOKIE_MAX_AGE = 400 * 24 * 3600

export interface Session {
  user: User
  deviceId: string
}

const SEEN_INTERVAL_MS = 3600_000

/** 从请求头里认出是谁。网页请求和协作连接都走这里。 */
export async function sessionFrom(db: Db, cookieHeader: string | undefined | null): Promise<Session | null> {
  const key = cookieHeader ? parse(cookieHeader, COOKIE)[COOKIE] : undefined
  if (!key) return null
  const device = await db.device.findUnique({ where: { keyHash: digest(key) }, include: { user: true } })
  if (!device || device.revokedAt || device.user.disabledAt) return null
  if (Date.now() - device.lastSeenAt.getTime() > SEEN_INTERVAL_MS) {
    await db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } })
  }
  return { user: device.user, deviceId: device.id }
}

/** 别的网站也能让浏览器往主机发请求，所以要核对请求确实来自主机自己的页面。 */
export const isSameOrigin = (origin: string | null | undefined, host: string | null | undefined): boolean =>
  Boolean(host) && origin === `http://${host}`
```

新建 `apps/server/src/services.ts`：

```ts
import type { Db } from './db/open.ts'

/** 各个接口共用的东西，启动时组装一次。 */
export interface Services {
  db: Db
  /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
  ownerKey: string
  hostId: string
  version: string
  port: () => number
}

export const SETTINGS = { hostId: 'host_id', teamName: 'team_name', ownerId: 'owner_id' } as const

export async function readSetting(db: Db, key: string): Promise<string | null> {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? null
}

export async function writeSetting(db: Pick<Db, 'setting'>, key: string, value: string): Promise<void> {
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })
}
```

- [ ] **Step 4: 写接口的统一处理**

`mount` 按约定注册接口：先核对来源和身份，再校验参数，返回前核对结果。别的网站也能让浏览器往主机发请求，所以修改类请求要核对来源。

新建 `apps/server/src/http.ts`：

```ts
import { ERROR_STATUS } from '@juben/contract'
import type { ErrorCode, Role, Route } from '@juben/contract'
import type { Context, Hono } from 'hono'
import type { z } from 'zod'
import type { Session } from './auth/session.ts'
import { isSameOrigin, sessionFrom } from './auth/session.ts'
import type { Db } from './db/open.ts'
import { ApiError } from './errors.ts'

export type Env = { Variables: { session: Session | null } }
export type App = Hono<Env>

const LEVEL: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 }

export function requireRole(session: Session | null, role: Role): Session {
  if (!session) throw new ApiError('unauthorized', '还没有加入，或者这台电脑已经被退出')
  if (LEVEL[session.user.role] < LEVEL[role]) throw new ApiError('forbidden', '你的身份不能做这个操作')
  return session
}

function check<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new ApiError('invalid', result.error.issues[0]?.message ?? '内容格式不对')
}

async function readBody(c: Context): Promise<unknown> {
  if (c.req.method === 'GET') return {}
  const text = await c.req.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiError('invalid', '内容格式不对')
  }
}

interface Input<P extends z.ZodType, B extends z.ZodType> {
  params: z.output<P>
  body: z.output<B>
  c: Context<Env>
}

/** 按约定注册一个要登录的接口：先核对身份，再校验参数，返回前核对结果。 */
export function mount<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  app: App,
  route: Route<P, B, R>,
  handler: (input: Input<P, B> & { session: Session }) => Promise<z.input<R>>,
): void {
  const { access } = route
  if (access === 'public') throw new Error(`${route.path} 不用登录，请用 mountPublic`)
  app.on(route.method, route.path, async (c) => {
    const session = requireRole(c.get('session'), access)
    const params = check(route.params, c.req.param())
    const body = check(route.body, await readBody(c))
    return c.json(route.response.parse(await handler({ params, body, session, c })) as object)
  })
}

export function mountPublic<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  app: App,
  route: Route<P, B, R>,
  handler: (input: Input<P, B>) => Promise<z.input<R>>,
): void {
  if (route.access !== 'public') throw new Error(`${route.path} 要登录，请用 mount`)
  app.on(route.method, route.path, async (c) => {
    const params = check(route.params, c.req.param())
    const body = check(route.body, await readBody(c))
    return c.json(route.response.parse(await handler({ params, body, c })) as object)
  })
}

/** 所有 /api 请求先过这里：核对来源、认出是谁。 */
export function guard(app: App, db: Db): void {
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && !isSameOrigin(c.req.header('origin'), c.req.header('host'))) {
      throw new ApiError('forbidden', '请求不是从剧本应用的页面发出的')
    }
    c.set('session', await sessionFrom(db, c.req.header('cookie')))
    await next()
    c.header('Cache-Control', c.res.headers.get('Cache-Control') ?? 'no-store')
  })
}

const reply = (c: Context, code: ErrorCode, message: string) => c.json({ error: { code, message } }, ERROR_STATUS[code])

export function handleErrors(app: App): void {
  app.onError((error, c) => {
    if (error instanceof ApiError) return reply(c, error.code, error.message)
    console.error(`[${c.req.method} ${c.req.path}]`, error)
    return reply(c, 'internal', '主机出错了，请稍后再试')
  })
}
```

- [ ] **Step 5: 写首次设置和加入**

邀请码只能用一次。两台电脑同时用同一个邀请码时，靠数据库的条件更新保证只有一台成功。

新建 `apps/server/src/auth/routes.ts`：

```ts
import { api } from '@juben/contract'
import type { Me } from '@juben/contract'
import { newId } from '@juben/script'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError } from '../errors.ts'
import { mount, mountPublic } from '../http.ts'
import type { App } from '../http.ts'
import { nextColor } from '../members/colors.ts'
import { readSetting, SETTINGS, writeSetting } from '../services.ts'
import type { Services } from '../services.ts'
import { digest, newSecret, sameSecret } from './secrets.ts'
import { COOKIE, COOKIE_MAX_AGE, sessionFrom } from './session.ts'

function remember(c: Context, key: string): void {
  setCookie(c, COOKIE, key, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: COOKIE_MAX_AGE })
}

/** 给这台电脑发一把登录密钥，写进页面脚本读不到的 cookie。 */
async function addDevice(db: Db, c: Context, userId: string, name: string): Promise<void> {
  const key = newSecret()
  const now = new Date()
  await db.device.create({
    data: { id: newId(), keyHash: digest(key), userId, name, createdAt: now, lastSeenAt: now },
  })
  remember(c, key)
}

export function authRoutes(app: App, services: Services): void {
  const { db } = services
  const meOf = async (user: User): Promise<Me> => ({
    user: { id: user.id, name: user.name, role: user.role, color: user.color },
    teamName: (await readSetting(db, SETTINGS.teamName)) ?? '',
    version: services.version,
  })

  // 主机那台电脑用本机钥匙进入：第一次用来设置团队，以后以第一位管理员的身份登录。
  mountPublic(app, api.owner, async ({ body, c }) => {
    if (!sameSecret(body.key, services.ownerKey)) {
      throw new ApiError('forbidden', '本机进入链接已经失效，请用主机最新显示的链接')
    }
    const ownerId = await readSetting(db, SETTINGS.ownerId)
    if (ownerId) {
      const current = await sessionFrom(db, c.req.header('cookie'))
      const owner = await db.user.findUniqueOrThrow({ where: { id: ownerId } })
      if (current?.user.id !== ownerId) await addDevice(db, c, ownerId, body.deviceName)
      return meOf(owner)
    }
    if (!body.setup) throw new ApiError('invalid', '请先填写团队名和你的名字')
    const { teamName, name } = body.setup
    const owner = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { id: newId(), name, role: 'admin', color: nextColor(0), createdAt: new Date() },
      })
      await writeSetting(tx, SETTINGS.teamName, teamName)
      await writeSetting(tx, SETTINGS.ownerId, user.id)
      return user
    })
    await addDevice(db, c, owner.id, body.deviceName)
    return meOf(owner)
  })

  mountPublic(app, api.join, async ({ body, c }) => {
    const invite = await db.invite.findUnique({
      where: { codeHash: digest(body.code) },
      include: { user: true },
    })
    // 不透露邀请码属于谁。
    if (!invite || invite.user.disabledAt) throw new ApiError('not_found', '邀请码不对，请检查有没有复制完整')
    const now = new Date()
    if (invite.expiresAt <= now) throw new ApiError('invite_expired', '这个邀请码过期了，请管理员再发一个')
    // 两个人同时用同一个邀请码时，只有一个能改到这一行。
    const claimed = await db.invite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: now } })
    if (claimed.count === 0) throw new ApiError('invite_expired', '这个邀请码已经用过了，请管理员再发一个')
    await addDevice(db, c, invite.userId, body.deviceName)
    return meOf(invite.user)
  })

  mount(app, api.me, async ({ session, c }) => {
    // 每次打开都重新计时，常用的电脑不会过期。
    remember(c, getCookie(c, COOKIE)!)
    return meOf(session.user)
  })
}
```

- [ ] **Step 6: 写成员接口**

邀请链接把邀请码放在 `#` 后面，浏览器不会把这部分发给服务器，也就不会进日志。

新建 `apps/server/src/members/addresses.ts`：

```ts
import { networkInterfaces } from 'node:os'

const PRIVATE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/

/** 同事能访问到的内网地址。连着多个网络时会有好几个，常见的内网网段排前面。 */
export function lanAddresses(): string[] {
  const all = Object.values(networkInterfaces()).flatMap((list) => list ?? [])
  const usable = all.filter((item) => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
  return [...new Set(usable.map((item) => item.address))].sort(
    (a, b) => Number(PRIVATE.test(b)) - Number(PRIVATE.test(a)),
  )
}
```

新建 `apps/server/src/members/colors.ts`：

```ts
/** 每个人的光标和标记颜色，深浅两种背景上都看得清。 */
const COLORS = [
  '#e5484d',
  '#3e8bff',
  '#30a46c',
  '#e08700',
  '#8e4ec6',
  '#12a5b0',
  '#d6409f',
  '#7a8b00',
  '#a8653a',
  '#5b6ee1',
]

export const nextColor = (count: number): string => COLORS[count % COLORS.length]!
```

新建 `apps/server/src/members/routes.ts`：

```ts
import { api } from '@juben/contract'
import type { Invite } from '@juben/contract'
import { newId } from '@juben/script'
import { digest, newSecret } from '../auth/secrets.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import { readSetting, SETTINGS } from '../services.ts'
import type { Services } from '../services.ts'
import { lanAddresses } from './addresses.ts'
import { nextColor } from './colors.ts'

const INVITE_DAYS = 7
const ok = { ok: true } as const

export function memberRoutes(app: App, { db, port }: Services): void {
  async function invite(userId: string): Promise<Invite> {
    const code = newSecret()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 3600_000)
    await db.$transaction([
      // 再发一个时，之前没用的作废，免得流出去的旧邀请码还能用。
      db.invite.deleteMany({ where: { userId, usedAt: null } }),
      db.invite.create({ data: { id: newId(), codeHash: digest(code), userId, createdAt: now, expiresAt } }),
    ])
    const hosts = lanAddresses()
    // 邀请码放在 # 后面，浏览器不会把它发到服务器，也就不会进日志。
    const links = (hosts.length > 0 ? hosts : ['127.0.0.1']).map((host) => `http://${host}:${port()}/join#${code}`)
    return { links, expiresAt: expiresAt.toISOString() }
  }

  async function find(id: string) {
    const user = await db.user.findUnique({ where: { id } })
    if (!user) throw notFound('成员')
    return user
  }

  mount(app, api.members, async () => {
    const [ownerId, users] = await Promise.all([
      readSetting(db, SETTINGS.ownerId),
      db.user.findMany({
        orderBy: { createdAt: 'asc' },
        include: {
          devices: { where: { revokedAt: null }, orderBy: { lastSeenAt: 'desc' } },
          invites: { where: { usedAt: null, expiresAt: { gt: new Date() } } },
        },
      }),
    ])
    return users.map((user) => ({
      id: user.id,
      name: user.name,
      color: user.color,
      role: user.role,
      isOwner: user.id === ownerId,
      disabled: user.disabledAt !== null,
      inviteExpiresAt: user.invites[0]?.expiresAt.toISOString() ?? null,
      devices: user.devices.map(({ id, name, lastSeenAt }) => ({ id, name, lastSeenAt: lastSeenAt.toISOString() })),
    }))
  })

  mount(app, api.createMember, async ({ body }) => {
    const color = nextColor(await db.user.count())
    const user = await db.user.create({ data: { id: newId(), ...body, color, createdAt: new Date() } })
    return invite(user.id)
  })

  mount(app, api.inviteMember, async ({ params }) => {
    const user = await find(params.id)
    if (user.disabledAt) throw new ApiError('conflict', '这个人已经停用，请先恢复')
    return invite(user.id)
  })

  mount(app, api.updateMember, async ({ params, body }) => {
    const user = await find(params.id)
    const { disabled, ...profile } = body
    const isOwner = user.id === (await readSetting(db, SETTINGS.ownerId))
    if (isOwner && (disabled || (body.role && body.role !== 'admin'))) {
      throw new ApiError('conflict', '第一位管理员不能停用，也不能改身份')
    }
    const now = new Date()
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { ...profile, ...(disabled === undefined ? {} : { disabledAt: disabled ? now : null }) },
      })
      if (disabled) {
        await tx.device.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } })
        await tx.invite.deleteMany({ where: { userId: user.id, usedAt: null } })
      }
    })
    return ok
  })

  mount(app, api.revokeDevice, async ({ params }) => {
    const revoked = await db.device.updateMany({
      where: { id: params.id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    if (revoked.count === 0) throw notFound('这台电脑')
    return ok
  })
}
```

- [ ] **Step 7: 写启动主机**

新建 `apps/server/src/server.ts`：

```ts
import type { Server } from 'node:http'
import { serve } from '@hono/node-server'
import { healthSchema, paths } from '@juben/contract'
import { newId } from '@juben/script'
import { Hono } from 'hono'
import { authRoutes } from './auth/routes.ts'
import { openDatabase } from './db/open.ts'
import { guard, handleErrors } from './http.ts'
import type { Env } from './http.ts'
import { memberRoutes } from './members/routes.ts'
import { readSetting, SETTINGS, writeSetting } from './services.ts'
import type { Services } from './services.ts'

export interface ServerOptions {
  dataDir: string
  /** 0 表示随便挑一个空闲端口，测试用。 */
  port: number
  hostname?: string
  ownerKey: string
  version: string
}

export async function startServer(options: ServerOptions) {
  const database = await openDatabase(options.dataDir)
  const { db } = database
  try {
    const hostId = (await readSetting(db, SETTINGS.hostId)) ?? newId()
    await writeSetting(db, SETTINGS.hostId, hostId)

    let port = options.port
    const services: Services = {
      db,
      ownerKey: options.ownerKey,
      hostId,
      version: options.version,
      port: () => port,
    }

    const app = new Hono<Env>()
    handleErrors(app)
    app.get(paths.health, async (c) =>
      c.json(
        healthSchema.parse({ hostId, teamName: await readSetting(db, SETTINGS.teamName), version: options.version }),
      ),
    )
    guard(app, db)
    authRoutes(app, services)
    memberRoutes(app, services)
    app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))

    const server = await new Promise<Server>((done, fail) => {
      const listening = serve({ fetch: app.fetch, port, hostname: options.hostname ?? '0.0.0.0' }, (info) => {
        port = info.port
        done(listening)
      }) as Server
      listening.once('error', fail)
    })

    return {
      port,
      hostId,
      async close() {
        await new Promise((done) => {
          server.close(done)
          server.closeAllConnections()
        })
        await database.close()
      },
    }
  } catch (error) {
    await database.close()
    throw error
  }
}
```

- [ ] **Step 8: 运行，确认通过**

运行：

```bash
pnpm vitest run apps/server/test/members.test.ts
```

预期：通过，显示 `Tests 9 passed (9)`。

- [ ] **Step 9: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(server): 登录、邀请和成员"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
