# Task 5: 页面和主机之间的约定

> 第 5 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 5 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 每个接口的路径、身份要求、收什么、回什么都只写在一处，主机照它校验，页面照它调用。

**怎么验证：** `pnpm test`，新增 7 条。

**Files:**

- Create: `packages/contract/package.json` — 约定包的依赖
- Create: `packages/contract/tsconfig.json` — 这个包的 TypeScript 设置
- Create: `packages/contract/src/common.ts` — 身份、状态、输入限制、错误码
- Create: `packages/contract/src/routes.ts` — 每个接口的路径、身份要求、收什么、回什么
- Create: `packages/contract/src/collab.ts` — 协作通知的格式和各种间隔
- Create: `packages/contract/src/client.ts` — 按约定调用接口，页面和测试共用
- Create: `packages/contract/src/index.ts` — 约定包的入口
- Test: `packages/contract/test/contract.test.ts` — 约定本身的检查

**Interfaces:**

- Consumes: 无

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// packages/contract/src/client.ts
class RequestError extends Error {
  readonly code: ErrorCode | 'offline'
  constructor(code: ErrorCode | 'offline', message: string)
}
function sendChecked(send: Send, path: string, init: RequestInit = {}): Promise<Response>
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

// packages/contract/src/collab.ts
const documentName: (scriptId: string) => string
const scriptIdOf: (name: string) => string | null
const BEAT_INTERVAL_MS = 3_000
const BEAT_TIMEOUT_MS = 8_000
const WRITING_WINDOW_MS = 30_000
const serverMessageSchema: z.ZodType<ServerMessage>
type ServerMessage =
  | { t: 'beat' }
  | { t: 'dirty'; rev: number }
  | { t: 'saved'; rev: number; at: string }
  | { t: 'save-failed'; reason: string }
  | { t: 'state'; canEdit: boolean; title: string; defaultTarget: number; version: string; format: number }
  | { t: 'gone' }
const presenceSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), color: z.string() }),
  writing: z.array(z.string()).catch([]),
})
type Presence = { user: { id: string; name: string; color: string }; writing: string[] }

// packages/contract/src/common.ts
const roleSchema = z.enum(['admin', 'editor', 'viewer'])
type Role = 'admin' | 'editor' | 'viewer'
const ROLE_LABELS: Record<Role, string>
const STATUS_LABELS: Record<ScriptStatus, string>
const canEditScript: (role: Role, status: ScriptStatus) => boolean
const personName = label('名字', 20)
const teamName = label('团队名', 40)
const deviceName = label('电脑名', 60)
const projectName = label('项目名')
const scriptTitle = label('剧本名', 120)
const targetSeconds = z.number().min(0.1, '目标时长至少 0.1 秒').max(600, '目标时长最多 600 秒')
const idSchema = z.string().regex(/^[0-9a-z]{16}$/, '编号不对')
const assetIdSchema = z.string().regex(/^[0-9a-f]{64}$/, '图片编号不对')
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
type ErrorCode = keyof typeof ERROR_STATUS
type ScriptStatus = 'draft' | 'review' | 'approved'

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
const healthSchema = z.object({ hostId: z.string(), teamName: z.string().nullable(), version: z.string() })
type Person = { id: string; name: string; color: string }
type Me = {
  user: { id: string; name: string; color: string; role: 'admin' | 'editor' | 'viewer' }
  teamName: string
  version: string
}
type Member = {
  id: string
  name: string
  color: string
  role: 'admin' | 'editor' | 'viewer'
  isOwner: boolean
  disabled: boolean
  inviteExpiresAt: string | null
  devices: { id: string; name: string; lastSeenAt: string }[]
}
type Invite = { links: string[]; expiresAt: string }
type Project = { id: string; name: string; scriptCount: number; updatedAt: string }
type Script = {
  id: string
  projectId: string
  title: string
  status: 'draft' | 'review' | 'approved'
  defaultTarget: number
  segmentCount: number
  shotCount: number
  totalTenths: number
  updatedAt: string
  updatedBy: string
}
type TrashItem = { type: 'project' | 'script'; id: string; name: string; from: string | null; deletedAt: string }
const MAX_MARKDOWN_LENGTH = 2_000_000
const api: Record<
  | 'owner'
  | 'join'
  | 'me'
  | 'members'
  | 'createMember'
  | 'updateMember'
  | 'inviteMember'
  | 'revokeDevice'
  | 'projects'
  | 'createProject'
  | 'renameProject'
  | 'trashProject'
  | 'scripts'
  | 'script'
  | 'createScript'
  | 'updateScript'
  | 'copyScript'
  | 'trashScript'
  | 'trash'
  | 'restore'
  | 'purge',
  Route
>
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}
const MAX_IMAGE_BYTES: number
const IMAGE_TYPES: readonly ['image/png', 'image/jpeg', 'image/webp']
const assetSchema = z.object({ id: z.string(), width: z.number(), height: z.number() })
```

---

- [x] **Step 1: 建约定包，写测试**

新建 `packages/contract/package.json`：

```json
{
  "name": "@juben/contract",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "dependencies": {
    "zod": "4.6.7"
  }
}
```

新建 `packages/contract/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src", "test"]
}
```

新建 `packages/contract/test/contract.test.ts`：

```ts
import { expect, it } from 'vitest'
import { api, canEditScript, scriptIdOf, documentName, serverMessageSchema } from '../src/index.ts'

it('每个接口的地址加方法都不重复', () => {
  const keys = Object.values(api).map((route) => `${route.method} ${route.path}`)
  expect(new Set(keys).size).toBe(keys.length)
})

it('地址里有编号的接口都声明了参数', () => {
  for (const route of Object.values(api)) {
    const declared = Object.keys(route.params.shape)
    const used = [...route.path.matchAll(/:(\w+)/g)].map((match) => match[1])
    expect([route.path, declared]).toEqual([route.path, used])
  }
})

it('不用登录的接口只有本机进入和加入', () => {
  const open = Object.entries(api).filter(([, route]) => route.access === 'public')
  expect(open.map(([name]) => name)).toEqual(['owner', 'join'])
})

it('只读身份和已批准的剧本都不能改', () => {
  expect([
    canEditScript('viewer', 'draft'),
    canEditScript('editor', 'draft'),
    canEditScript('editor', 'review'),
    canEditScript('admin', 'approved'),
  ]).toEqual([false, true, true, false])
})

it('名字前后空格去掉，空名字给出中文提示', () => {
  expect(api.createProject.body.parse({ name: '  出游 ' })).toEqual({ name: '出游' })
  expect(api.createProject.body.safeParse({ name: ' ' }).error!.issues[0]!.message).toBe('项目名不能为空')
})

it('协作文档名和剧本编号能互相换算', () => {
  expect(scriptIdOf(documentName('0123456789abcdef'))).toBe('0123456789abcdef')
  expect(scriptIdOf('script:../x')).toBeNull()
})

it('不认识的通知会被拒绝', () => {
  expect(serverMessageSchema.safeParse({ t: '别的' }).success).toBe(false)
})
```

运行：

```bash
pnpm install
```

预期：最后一行以 `Done in` 开头。

- [x] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run packages/contract/
```

预期：失败，提示 `Cannot find module '../src/index.ts'`。

- [x] **Step 3: 写身份、状态、输入限制和错误码**

错误说明直接用中文写在这里，页面和主机显示的是同一句话。

新建 `packages/contract/src/common.ts`：

```ts
import { z } from 'zod'

// 页面的安全策略不允许动态生成代码，所以关掉 Zod 的这项优化，否则控制台一直报错。
z.config({ jitless: true })

export const roleSchema = z.enum(['admin', 'editor', 'viewer'])
export type Role = z.infer<typeof roleSchema>
export const ROLE_LABELS: Record<Role, string> = { admin: '管理员', editor: '编辑', viewer: '只读' }

/** 第一份计划只用到草稿，批准流程在第二份计划里加。 */
export const statusSchema = z.enum(['draft', 'review', 'approved'])
export type ScriptStatus = z.infer<typeof statusSchema>
export const STATUS_LABELS: Record<ScriptStatus, string> = {
  draft: '草稿',
  review: '待批准',
  approved: '已批准',
}

export const canEditScript = (role: Role, status: ScriptStatus): boolean => role !== 'viewer' && status !== 'approved'

const label = (what: string, max = 80) =>
  z.string().trim().min(1, `${what}不能为空`).max(max, `${what}最多 ${max} 个字`)

export const personName = label('名字', 20)
export const teamName = label('团队名', 40)
export const deviceName = label('电脑名', 60)
export const projectName = label('项目名')
export const scriptTitle = label('剧本名', 120)
export const targetSeconds = z.number().min(0.1, '目标时长至少 0.1 秒').max(600, '目标时长最多 600 秒')

export const idSchema = z.string().regex(/^[0-9a-z]{16}$/, '编号不对')
export const assetIdSchema = z.string().regex(/^[0-9a-f]{64}$/, '图片编号不对')
export const timeSchema = z.iso.datetime()

export const ERROR_STATUS = {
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
export type ErrorCode = keyof typeof ERROR_STATUS

/** 出错时的统一格式。message 是中文，可以直接给用户看。 */
export const errorSchema = z.object({
  error: z.object({
    code: z.enum(Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]]),
    message: z.string(),
  }),
})
```

- [x] **Step 4: 写全部接口**

新建 `packages/contract/src/routes.ts`：

```ts
import { z } from 'zod'
import {
  deviceName,
  idSchema,
  personName,
  projectName,
  roleSchema,
  scriptTitle,
  statusSchema,
  targetSeconds,
  teamName,
  timeSchema,
} from './common.ts'

/** 一个接口的全部约定。主机用它校验和注册，页面用它调用，两边不会对不上。 */
export interface Route<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType> {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  /** public 不用登录；viewer 表示登录就行；editor、admin 表示至少要这个身份。 */
  access: 'public' | 'viewer' | 'editor' | 'admin'
  params: P
  body: B
  response: R
}

const none = z.object({})
const byId = z.object({ id: idSchema })
const ok = z.object({ ok: z.literal(true) })

function route<R extends z.ZodType, P extends z.ZodType = typeof none, B extends z.ZodType = typeof none>(
  definition: Pick<Route<P, B, R>, 'method' | 'path' | 'access' | 'response'> & { params?: P; body?: B },
): Route<P, B, R> {
  return { params: none as unknown as P, body: none as unknown as B, ...definition }
}

export const healthSchema = z.object({
  hostId: z.string(),
  /** 还没设置过时为 null。 */
  teamName: z.string().nullable(),
  version: z.string(),
})

export const personSchema = z.object({ id: idSchema, name: z.string(), color: z.string() })
export type Person = z.infer<typeof personSchema>

export const meSchema = z.object({
  user: personSchema.extend({ role: roleSchema }),
  teamName: z.string(),
  version: z.string(),
})
export type Me = z.infer<typeof meSchema>

export const memberSchema = personSchema.extend({
  role: roleSchema,
  /** 第一位管理员，不能停用或改身份。 */
  isOwner: z.boolean(),
  disabled: z.boolean(),
  /** 还没用过、也没过期的邀请。 */
  inviteExpiresAt: timeSchema.nullable(),
  devices: z.array(z.object({ id: idSchema, name: z.string(), lastSeenAt: timeSchema })),
})
export type Member = z.infer<typeof memberSchema>

/** 邀请码只在生成时出现一次，主机只存摘要。 */
export const inviteSchema = z.object({ links: z.array(z.string()), expiresAt: timeSchema })
export type Invite = z.infer<typeof inviteSchema>

export const projectSchema = z.object({
  id: idSchema,
  name: z.string(),
  scriptCount: z.number(),
  updatedAt: timeSchema,
})
export type Project = z.infer<typeof projectSchema>

export const scriptSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  title: z.string(),
  status: statusSchema,
  defaultTarget: z.number(),
  segmentCount: z.number(),
  shotCount: z.number(),
  totalTenths: z.number(),
  updatedAt: timeSchema,
  updatedBy: z.string(),
})
export type Script = z.infer<typeof scriptSchema>

export const trashItemSchema = z.object({
  type: z.enum(['project', 'script']),
  id: idSchema,
  name: z.string(),
  /** 剧本所在的项目名；项目自己为 null。 */
  from: z.string().nullable(),
  deletedAt: timeSchema,
})
export type TrashItem = z.infer<typeof trashItemSchema>
const trashRef = z.object({ type: trashItemSchema.shape.type, id: idSchema })

export const MAX_MARKDOWN_LENGTH = 2_000_000

export const api = {
  owner: route({
    method: 'POST',
    path: '/api/owner',
    access: 'public',
    body: z.object({
      key: z.string(),
      deviceName,
      /** 只有第一次设置时需要。 */
      setup: z.object({ teamName, name: personName }).optional(),
    }),
    response: meSchema,
  }),
  join: route({
    method: 'POST',
    path: '/api/join',
    access: 'public',
    body: z.object({ code: z.string().max(100), deviceName }),
    response: meSchema,
  }),
  me: route({ method: 'GET', path: '/api/me', access: 'viewer', response: meSchema }),

  members: route({
    method: 'GET',
    path: '/api/members',
    access: 'admin',
    response: z.array(memberSchema),
  }),
  createMember: route({
    method: 'POST',
    path: '/api/members',
    access: 'admin',
    body: z.object({ name: personName, role: roleSchema }),
    response: inviteSchema,
  }),
  updateMember: route({
    method: 'PATCH',
    path: '/api/members/:id',
    access: 'admin',
    params: byId,
    body: z.object({ name: personName, role: roleSchema, disabled: z.boolean() }).partial(),
    response: ok,
  }),
  inviteMember: route({
    method: 'POST',
    path: '/api/members/:id/invite',
    access: 'admin',
    params: byId,
    response: inviteSchema,
  }),
  revokeDevice: route({
    method: 'DELETE',
    path: '/api/devices/:id',
    access: 'admin',
    params: byId,
    response: ok,
  }),

  projects: route({
    method: 'GET',
    path: '/api/projects',
    access: 'viewer',
    response: z.array(projectSchema),
  }),
  createProject: route({
    method: 'POST',
    path: '/api/projects',
    access: 'editor',
    body: z.object({ name: projectName }),
    response: projectSchema,
  }),
  renameProject: route({
    method: 'PATCH',
    path: '/api/projects/:id',
    access: 'editor',
    params: byId,
    body: z.object({ name: projectName }),
    response: ok,
  }),
  trashProject: route({
    method: 'DELETE',
    path: '/api/projects/:id',
    access: 'editor',
    params: byId,
    response: ok,
  }),

  scripts: route({
    method: 'GET',
    path: '/api/projects/:id/scripts',
    access: 'viewer',
    params: byId,
    response: z.array(scriptSchema),
  }),
  script: route({
    method: 'GET',
    path: '/api/scripts/:id',
    access: 'viewer',
    params: byId,
    response: scriptSchema,
  }),
  createScript: route({
    method: 'POST',
    path: '/api/scripts',
    access: 'editor',
    body: z.object({
      projectId: idSchema,
      title: scriptTitle,
      /** 导入时带上 Markdown 原文，由主机识别并写入。 */
      markdown: z.string().max(MAX_MARKDOWN_LENGTH, '内容太长').optional(),
    }),
    response: scriptSchema,
  }),
  updateScript: route({
    method: 'PATCH',
    path: '/api/scripts/:id',
    access: 'editor',
    params: byId,
    body: z.object({ title: scriptTitle, projectId: idSchema, defaultTarget: targetSeconds }).partial(),
    response: scriptSchema,
  }),
  copyScript: route({
    method: 'POST',
    path: '/api/scripts/:id/copy',
    access: 'editor',
    params: byId,
    response: scriptSchema,
  }),
  trashScript: route({
    method: 'DELETE',
    path: '/api/scripts/:id',
    access: 'editor',
    params: byId,
    response: ok,
  }),

  trash: route({
    method: 'GET',
    path: '/api/trash',
    access: 'editor',
    response: z.array(trashItemSchema),
  }),
  restore: route({
    method: 'POST',
    path: '/api/trash/restore',
    access: 'editor',
    body: trashRef,
    response: ok,
  }),
  purge: route({
    method: 'POST',
    path: '/api/trash/purge',
    access: 'admin',
    body: trashRef,
    response: ok,
  }),
}

/** 不走 JSON 的接口：上传、下载。 */
export const paths = {
  health: '/health',
  collab: '/collab',
  assets: '/api/assets',
  asset: (id: string) => `/api/assets/${id}`,
  thumbnail: (id: string) => `/api/assets/${id}/thumbnail`,
  excel: (scriptId: string) => `/api/scripts/${scriptId}/export.xlsx`,
}

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const assetSchema = z.object({ id: z.string(), width: z.number(), height: z.number() })
```

- [x] **Step 5: 写协作通知和调用接口的函数**

`createClient` 不直接用 `fetch`，由调用的人传进来：页面传浏览器的，测试传带 cookie 的。

新建 `packages/contract/src/collab.ts`：

```ts
import { z } from 'zod'

/** 协作连接里除正文以外的通知。 */

export const documentName = (scriptId: string): string => `script:${scriptId}`
export const scriptIdOf = (name: string): string | null => /^script:([0-9a-z]{16})$/.exec(name)?.[1] ?? null

/**
 * 主机每 3 秒给每个窗口发一次心跳，页面 8 秒没收到就算断线。
 * 由主机来发，是因为浏览器会把后台窗口的定时器放慢到每分钟一次，页面自己发会误判断线。
 */
export const BEAT_INTERVAL_MS = 3_000
export const BEAT_TIMEOUT_MS = 8_000
/** 这段时间内改过，就算「正在写」。 */
export const WRITING_WINDOW_MS = 30_000

export const serverMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('beat') }),
  /** 有还没写进硬盘的改动。rev 每次改动加 1。 */
  z.object({ t: z.literal('dirty'), rev: z.number() }),
  /** rev 以及之前的改动都写进硬盘了。 */
  z.object({ t: z.literal('saved'), rev: z.number(), at: z.string() }),
  z.object({ t: z.literal('save-failed'), reason: z.string() }),
  /** 刚连上时，以及身份、剧本名、目标时长、状态有变化时发。 */
  z.object({
    t: z.literal('state'),
    canEdit: z.boolean(),
    title: z.string(),
    defaultTarget: z.number(),
    /** 主机的版本和剧本格式号。和页面自己的不一样，就该刷新页面。 */
    version: z.string(),
    format: z.number(),
  }),
  /** 剧本被删到回收站了。 */
  z.object({ t: z.literal('gone') }),
])
export type ServerMessage = z.infer<typeof serverMessageSchema>

/** 每个人在线状态里带的内容，其他人据此显示名字和「正在写」。 */
export const presenceSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), color: z.string() }),
  /** 正在写的内容块编号。30 秒没改就由本人移除，所以不用比对各台电脑的时钟。 */
  writing: z.array(z.string()).catch([]),
})
export type Presence = z.infer<typeof presenceSchema>
```

新建 `packages/contract/src/client.ts`：

```ts
import type { z } from 'zod'
import { errorSchema } from './common.ts'
import type { ErrorCode } from './common.ts'
import type { Route } from './routes.ts'

/** 主机回复的错误，或者根本连不上主机（offline）。message 可以直接给用户看。 */
export class RequestError extends Error {
  readonly code: ErrorCode | 'offline'

  constructor(code: ErrorCode | 'offline', message: string) {
    super(message)
    this.code = code
  }
}

export type Send = (path: string, init: RequestInit) => Promise<Response>

/** 发请求，把各种失败统一成 RequestError。上传图片等不走约定的接口也用它。 */
export async function sendChecked(send: Send, path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await send(path, init)
  } catch {
    throw new RequestError('offline', '连不上主机，请检查网络后再试')
  }
  if (response.ok) return response
  const failure = errorSchema.safeParse(await response.json().catch(() => null))
  if (failure.success) throw new RequestError(failure.data.error.code, failure.data.error.message)
  throw new RequestError('internal', `主机出错了（${response.status}）`)
}

type Empty = Record<never, never>
/** 没有必填内容时，这一项可以不传。 */
type Field<K extends string, V> = Empty extends V ? { [key in K]?: V } : { [key in K]: V }
type Input<P extends z.ZodType, B extends z.ZodType> = Field<'params', z.input<P>> & Field<'body', z.input<B>>
type Args<I> = Empty extends I ? [input?: I] : [input: I]

/** 按约定调用接口，返回值也按约定核对。 */
export const createClient =
  (send: Send) =>
  async <P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
    route: Route<P, B, R>,
    ...[input]: Args<Input<P, B>>
  ): Promise<z.output<R>> => {
    const params = (input?.params ?? {}) as Record<string, string>
    const path = route.path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name]!))
    const init: RequestInit = { method: route.method }
    if (route.method !== 'GET') {
      init.headers = { 'Content-Type': 'application/json' }
      init.body = JSON.stringify(input?.body ?? {})
    }
    const response = await sendChecked(send, path, init)
    return route.response.parse(await response.json())
  }
```

新建 `packages/contract/src/index.ts`：

```ts
export * from './client.ts'
export * from './collab.ts'
export * from './common.ts'
export * from './routes.ts'
```

- [x] **Step 6: 运行，确认通过**

运行：

```bash
pnpm vitest run packages/contract/
```

预期：通过，显示 `Tests 7 passed (7)`。

- [x] **Step 7: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(contract): 接口、协作通知和错误码的约定"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
