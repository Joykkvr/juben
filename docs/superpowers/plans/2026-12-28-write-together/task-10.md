# Task 10: 参考图的上传和下载

> 第 10 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 10 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 能上传、取回参考图和缩略图；不是图片的、超过 20 MB 的拒收；同一张图只存一份。

**怎么验证：** `pnpm test`，新增 4 条。

**Files:**

- Create: `apps/server/src/assets.ts` — 参考图的上传、存放、下载
- Modify: `apps/server/src/services.ts:1,7`
- Modify: `apps/server/src/server.ts:1,5,37,55`
- Test: `apps/server/test/assets.test.ts` — 图片的上传、格式、大小、权限

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/common.ts
const assetIdSchema = z.string().regex(/^[0-9a-f]{64}$/, '图片编号不对')

// packages/contract/src/routes.ts
const assetSchema = z.object({ id: z.string(), width: z.number(), height: z.number() })
const IMAGE_TYPES: readonly ['image/png', 'image/jpeg', 'image/webp']
const MAX_IMAGE_BYTES: number
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}

// apps/server/src/errors.ts
class ApiError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string)
}
const notFound: (what: string) => ApiError

// apps/server/src/http.ts
function requireRole(session: Session | null, role: Role): Session
type App = Hono<Env>
type Env = { Variables: { session: Session | null } }

// apps/server/src/services.ts
interface Services {
  db: Db
  collab: Collab
  assets: AssetStore
  /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
  ownerKey: string
  hostId: string
  version: string
  port: () => number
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
```

- Produces:

  - `POST paths.assets`，表单字段 `image`、`thumbnail`、`width`、`height`，返回 `assetSchema`；`GET paths.asset(id)` 取原图，`GET paths.thumbnail(id)` 取缩略图。

---

- [x] **Step 1: 写测试**

新建 `apps/server/test/assets.test.ts`：

```ts
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { assetSchema, MAX_IMAGE_BYTES, paths } from '@juben/contract'
import { expect, it } from 'vitest'
import type { Computer } from './harness.ts'
import { startTeam } from './harness.ts'

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

function upload(computer: Computer, image: BlobPart, thumbnail: BlobPart = PNG) {
  const form = new FormData()
  form.set('image', new File([image], '../../坏名字.png', { type: 'image/png' }))
  form.set('thumbnail', new File([thumbnail], 't.png'))
  form.set('width', '1')
  form.set('height', '1')
  return computer.fetch(paths.assets, { method: 'POST', body: form })
}

it('上传后能取回原图和缩略图，同一张只存一份', async () => {
  const { owner, dataDir } = await startTeam()
  const [first, second] = [await upload(owner, PNG), await upload(owner, PNG)]
  const { id } = assetSchema.parse(await first.json())
  expect(((await second.json()) as { id: string }).id).toBe(id)
  for (const path of [paths.asset(id), paths.thumbnail(id)]) {
    const response = await owner.fetch(path)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG)
  }
  expect(readdirSync(join(dataDir, 'images', id.slice(0, 2))).sort()).toEqual([id, `${id}.thumb`])
})

it('按内容判断格式：不是图片的拒收，不留下文件', async () => {
  const { owner, dataDir } = await startTeam()
  const response = await upload(owner, '<svg onload="alert(1)"/>')
  expect(response.status).toBe(415)
  expect(existsSync(join(dataDir, 'images'))).toBe(false)
})

it('超过 20 MB 的拒收', async () => {
  const { owner } = await startTeam()
  const big = new Uint8Array(MAX_IMAGE_BYTES + 1)
  big.set(PNG)
  expect((await upload(owner, big)).status).toBe(413)
})

it('没登录看不到图片，只读身份不能上传，编号不能写成路径', async () => {
  const { owner, computer, invite } = await startTeam()
  const { id } = assetSchema.parse(await (await upload(owner, PNG)).json())
  expect((await computer().fetch(paths.asset(id))).status).toBe(401)
  const viewer = await invite('阿青', 'viewer')
  expect((await upload(viewer, PNG)).status).toBe(403)
  expect((await viewer.fetch(paths.asset(id))).status).toBe(200)
  expect((await owner.fetch('/api/assets/..%2F..%2Fjuben.db')).status).toBe(404)
})
```

- [x] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run apps/server/test/assets.test.ts
```

预期：失败，接口还不存在，`Tests 4 failed (4)`。

- [x] **Step 3: 写图片接口**

按文件内容判断格式，不信文件名和浏览器说的类型。文件用内容的 SHA-256 命名，先写临时文件再改名，中途断电也不会留下写了一半的图片。缩略图由页面做好一起传，主机不需要图像处理组件。

新建 `apps/server/src/assets.ts`：

```ts
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { assetIdSchema, assetSchema, IMAGE_TYPES, MAX_IMAGE_BYTES, paths } from '@juben/contract'
import { ApiError, notFound } from './errors.ts'
import { requireRole } from './http.ts'
import type { App } from './http.ts'
import type { Services } from './services.ts'

const MAX_THUMBNAIL_BYTES = 512 * 1024

/** 按文件内容判断格式，不信文件名和浏览器说的类型。 */
export function sniffImage(bytes: Uint8Array): (typeof IMAGE_TYPES)[number] | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** 图片按内容的 SHA-256 命名存放，同一张只存一份，存好后不再改动。 */
export class AssetStore {
  private readonly directory: string

  constructor(directory: string) {
    this.directory = directory
  }

  path(id: string, thumbnail = false): string {
    return join(this.directory, id.slice(0, 2), thumbnail ? `${id}.thumb` : id)
  }

  /** 先写临时文件再改名，中途断电也不会留下写了一半的图片。 */
  async write(file: string, bytes: Uint8Array): Promise<void> {
    if (existsSync(file)) return
    mkdirSync(dirname(file), { recursive: true })
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, bytes, { flush: true })
      await rename(temporary, file)
    } finally {
      await rm(temporary, { force: true })
    }
  }
}

async function readImage(value: FormDataEntryValue | null, limit: number, what: string) {
  if (!(value instanceof File)) throw new ApiError('invalid', `缺少${what}`)
  if (value.size > limit)
    throw new ApiError('too_large', `${what}不能超过 ${Math.round(limit / 1024 / 1024) || 0.5} MB`)
  const bytes = new Uint8Array(await value.arrayBuffer())
  const mime = sniffImage(bytes)
  if (!mime) throw new ApiError('unsupported', '只支持 PNG、JPEG、WebP 图片')
  return { bytes, mime }
}

const dimension = (value: FormDataEntryValue | null): number => {
  const pixels = Number(value)
  if (!Number.isInteger(pixels) || pixels < 1 || pixels > 30_000) throw new ApiError('invalid', '图片宽高不对')
  return pixels
}

export function assetRoutes(app: App, { db, assets }: Services): void {
  app.post(paths.assets, async (c) => {
    const { user } = requireRole(c.get('session'), 'editor')
    const declared = Number(c.req.header('content-length') ?? 0)
    if (declared > MAX_IMAGE_BYTES + MAX_THUMBNAIL_BYTES + 10_000) throw new ApiError('too_large', '图片不能超过 20 MB')
    const form = await c.req.formData()
    const image = await readImage(form.get('image'), MAX_IMAGE_BYTES, '图片')
    const thumbnail = await readImage(form.get('thumbnail'), MAX_THUMBNAIL_BYTES, '缩略图')
    const [width, height] = [dimension(form.get('width')), dimension(form.get('height'))]

    const id = createHash('sha256').update(image.bytes).digest('hex')
    await assets.write(assets.path(id), image.bytes)
    await assets.write(assets.path(id, true), thumbnail.bytes)
    const data = { mime: image.mime, width, height, size: image.bytes.byteLength }
    const saved = await db.asset.upsert({
      where: { id },
      create: { id, ...data, uploadedById: user.id, createdAt: new Date() },
      update: {},
    })
    return c.json(assetSchema.parse(saved))
  })

  const serve = (path: string, thumbnail: boolean) =>
    app.get(path, async (c) => {
      requireRole(c.get('session'), 'viewer')
      const id = assetIdSchema.safeParse(c.req.param('id'))
      const row = id.success ? await db.asset.findUnique({ where: { id: id.data } }) : null
      if (!row) throw notFound('图片')
      const bytes = await readFile(assets.path(row.id, thumbnail)).catch(() => null)
      if (!bytes) throw notFound('图片')
      return c.body(new Uint8Array(bytes), 200, {
        'Content-Type': sniffImage(bytes) ?? row.mime,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      })
    })
  serve(paths.asset(':id'), false)
  serve(paths.thumbnail(':id'), true)
}
```

- [x] **Step 4: 接到主机上**

修改 `apps/server/src/services.ts`：

```diff
--- a/apps/server/src/services.ts
+++ b/apps/server/src/services.ts
@@ -1,3 +1,4 @@
+import type { AssetStore } from './assets.ts'
 import type { Collab } from './collab/collab.ts'
 import type { Db } from './db/open.ts'
 
@@ -5,6 +6,7 @@
 export interface Services {
   db: Db
   collab: Collab
+  assets: AssetStore
   /** 只有本机知道的钥匙，用来首次设置和以第一位管理员的身份进入。 */
   ownerKey: string
   hostId: string
```

修改 `apps/server/src/server.ts`：

```diff
--- a/apps/server/src/server.ts
+++ b/apps/server/src/server.ts
@@ -1,8 +1,10 @@
 import type { Server } from 'node:http'
+import { join } from 'node:path'
 import { serve } from '@hono/node-server'
 import { healthSchema, paths } from '@juben/contract'
 import { newId } from '@juben/script'
 import { Hono } from 'hono'
+import { AssetStore, assetRoutes } from './assets.ts'
 import { authRoutes } from './auth/routes.ts'
 import { Collab } from './collab/collab.ts'
 import { openDatabase } from './db/open.ts'
@@ -35,6 +37,7 @@
     const services: Services = {
       db,
       collab,
+      assets: new AssetStore(join(options.dataDir, 'images')),
       ownerKey: options.ownerKey,
       hostId,
       version: options.version,
@@ -53,6 +56,7 @@
     memberRoutes(app, services)
     projectRoutes(app, services)
     scriptRoutes(app, services)
+    assetRoutes(app, services)
     app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))
 
     const server = await new Promise<Server>((done, fail) => {
```

- [x] **Step 5: 运行，确认通过**

运行：

```bash
pnpm vitest run apps/server/test/assets.test.ts
```

预期：通过，显示 `Tests 4 passed (4)`。

- [x] **Step 6: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(server): 参考图的上传和下载"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
