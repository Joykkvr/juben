# Task 8: 项目、剧本、回收站和 Excel

> 第 8 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 8 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 能建项目和剧本，导入 Markdown，改名、移动、复制、删到回收站、恢复、彻底删除，导出分镜表 Excel。

**怎么验证：** `pnpm test`，新增 9 条。

**Files:**

- Create: `apps/server/src/projects/routes.ts` — 项目：列表、新建、改名、删到回收站
- Create: `apps/server/src/scripts/excel.ts` — 分镜表 Excel
- Create: `apps/server/src/scripts/routes.ts` — 剧本：列表、新建、导入、改名、移动、复制、回收站、导出
- Modify: `apps/server/test/harness.ts:4,14,62`
- Modify: `apps/server/src/server.ts:10,48`
- Test: `apps/server/test/scripts.test.ts` — 项目、剧本、回收站、导出的接口

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/common.ts
const idSchema = z.string().regex(/^[0-9a-z]{16}$/, '编号不对')

// packages/contract/src/routes.ts
const api: Record<
  | 'createProject'
  | 'updateScript'
  | 'scripts'
  | 'copyScript'
  | 'trashScript'
  | 'script'
  | 'trash'
  | 'restore'
  | 'purge'
  | 'trashProject'
  | 'createScript'
  | 'projects'
  | 'renameProject',
  Route
>
type Project = { id: string; name: string; scriptCount: number; updatedAt: string }
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}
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

// packages/script/src/ids.ts
function newId(): string

// packages/script/src/kinds.ts
const FIELD_KINDS: readonly ['visual', 'camera', 'sound', 'dialogue', 'note']
const KIND_LABELS: Record<FieldKind, string>
type FieldKind = (typeof FIELD_KINDS)[number]

// packages/script/src/markdown/export.ts
function exportMarkdown({ title, defaultTarget, doc }: ExportInput): string
interface ExportInput {
  title: string
  defaultTarget: number
  doc: JSONContent
}

// packages/script/src/markdown/import.ts
function importMarkdown(markdown: string): ImportedScript
interface ImportedScript {
  /** 没有一级标题时为 null，由调用方用文件名代替。 */
  title: string | null
  defaultTarget: number
  doc: JSONContent
}

// packages/script/src/outline.ts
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
function buildOutline(doc: PMNode, defaultTarget: number): Outline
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

// packages/script/src/seconds.ts
function formatTotal(tenths: number): string
const DEFAULT_TARGET_SECONDS = 15

// packages/script/src/ydoc.ts
function createScriptDoc(json: JSONContent): Y.Doc
const FORMAT_VERSION = 1
function readScriptDoc(ydoc: Y.Doc): PMNode

// apps/server/src/db/open.ts
type Db = PrismaClient

// apps/server/src/errors.ts
class ApiError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string)
}
const notFound: (what: string) => ApiError

// apps/server/src/http.ts
function mount<P extends z.ZodType, B extends z.ZodType, R extends z.ZodType>(
  app: App,
  route: Route<P, B, R>,
  handler: (input: Input<P, B> & { session: Session }) => Promise<z.input<R>>,
): void
type App = Hono<Env>
function requireRole(session: Session | null, role: Role): Session
interface Input<P extends z.ZodType, B extends z.ZodType> {
  params: z.output<P>
  body: z.output<B>
  c: Context<Env>
}
type Env = { Variables: { session: Session | null } }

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
function tamper(dataDir: string, sql: string, ...values: unknown[]): void
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/server/test/harness.ts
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

修改 `apps/server/test/harness.ts`：

```diff
--- a/apps/server/test/harness.ts
+++ b/apps/server/test/harness.ts
@@ -2,6 +2,7 @@
 import { api, createClient } from '@juben/contract'
 import type { Role } from '@juben/contract'
 import Database from 'better-sqlite3'
+import * as Y from 'yjs'
 import { startServer } from '../src/server.ts'
 import { later, temporaryDirectory } from './temporary.ts'
 
@@ -12,6 +13,18 @@
   const db = new Database(join(dataDir, 'juben.db'))
   db.prepare(sql).run(...values)
   db.close()
+}
+
+/** 硬盘上实际存着的内容。 */
+export function onDisk(dataDir: string, scriptId: string) {
+  const db = new Database(join(dataDir, 'juben.db'), { readonly: true })
+  const row = db
+    .prepare('SELECT state, shot_count FROM script_docs JOIN scripts ON scripts.id = script_id WHERE script_id = ?')
+    .get(scriptId) as { state: Buffer; shot_count: number }
+  db.close()
+  const doc = new Y.Doc()
+  Y.applyUpdate(doc, row.state)
+  return { doc, shotCount: row.shot_count }
 }
 
 /** 一台电脑：自己记着 cookie，像浏览器一样带上来源。 */
@@ -60,3 +73,13 @@
   }
   return { port: server.port, dataDir, computer, owner, enter, invite }
 }
+
+/** 已经设置好团队、建好一个项目的主机。 */
+export async function startTeam() {
+  const host = await startHost()
+  await host.enter()
+  const project = await host.owner.call(api.createProject, { body: { name: '线上出游' } })
+  const write = (title: string, markdown?: string) =>
+    host.owner.call(api.createScript, { body: { projectId: project.id, title, ...(markdown ? { markdown } : {}) } })
+  return { ...host, project, write }
+}
```

新建 `apps/server/test/scripts.test.ts`：

```ts
import { readdirSync, readFileSync } from 'node:fs'
import { api, paths } from '@juben/contract'
import { exportMarkdown, importMarkdown, readScriptDoc } from '@juben/script'
import type { JSONContent } from '@juben/script'
import ExcelJS from 'exceljs'
import { expect, it } from 'vitest'
import { onDisk, startTeam, tamper } from './harness.ts'

const FIXTURES = new URL('../../../packages/script/test/fixtures/', import.meta.url)
const stories = readdirSync(FIXTURES).filter((name) => name.endsWith('.md'))

const stored = (dataDir: string, scriptId: string) =>
  readScriptDoc(onDisk(dataDir, scriptId).doc).toJSON() as JSONContent

it('导入三份六格剧本：格数、镜数、总时长都对，存下来的内容和原文一致', async () => {
  const { write, dataDir } = await startTeam()
  const counts = []
  for (const name of stories) {
    const source = readFileSync(new URL(name, FIXTURES), 'utf8')
    const script = await write(name, source)
    counts.push([script.segmentCount, script.shotCount, script.totalTenths])
    const { title, defaultTarget } = importMarkdown(source)
    const doc = stored(dataDir, script.id)
    expect(exportMarkdown({ title: title!, defaultTarget, doc })).toBe(source.replace(/\n{3,}/g, '\n\n'))
  }
  expect(counts.sort()).toEqual([
    [6, 31, 900],
    [6, 33, 900],
    [6, 34, 900],
  ])
})

it('新剧本默认每格 15 秒，内容是一个空段落', async () => {
  const { write, dataDir } = await startTeam()
  const script = await write('空白')
  expect(script).toMatchObject({ defaultTarget: 15, segmentCount: 0, status: 'draft', updatedBy: '老张' })
  expect(stored(dataDir, script.id)).toMatchObject({ content: [{ type: 'paragraph' }] })
})

it('改名、改目标时长、移到别的项目', async () => {
  const { owner, invite, write, project } = await startTeam()
  const script = await write('旧名')
  const other = await owner.call(api.createProject, { body: { name: '另一个项目' } })
  const editor = await invite('小林', 'editor')
  const body = { title: '新名', defaultTarget: 12, projectId: other.id }
  await editor.call(api.updateScript, { params: { id: script.id }, body })
  expect(await owner.call(api.scripts, { params: { id: project.id } })).toEqual([])
  expect(await owner.call(api.scripts, { params: { id: other.id } })).toMatchObject([
    { title: '新名', defaultTarget: 12, updatedBy: '小林' },
  ])
})

it('复制出来的内容一样，所有编号都换新', async () => {
  const { owner, write, dataDir } = await startTeam()
  const source = await write('原本', '## A · 室内\n\n**1（2.0s · 特写）** 门开了。')
  const copy = await owner.call(api.copyScript, { params: { id: source.id } })
  expect(copy).toMatchObject({ title: '原本 副本', segmentCount: 1, shotCount: 1, totalTenths: 20 })
  const [before, after] = [source, copy].map(({ id }) => stored(dataDir, id).content!)
  expect(after!.map(({ attrs }) => attrs!.size)).toEqual([undefined, '特写'])
  expect(new Set([...before!, ...after!].map(({ attrs }) => attrs!.id)).size).toBe(4)
})

it('删除进回收站，编辑能恢复，只有管理员能彻底删除', async () => {
  const { owner, invite, write, project } = await startTeam()
  const editor = await invite('小林', 'editor')
  const script = await write('要删的')
  await editor.call(api.trashScript, { params: { id: script.id } })
  await expect(editor.call(api.script, { params: { id: script.id } })).rejects.toMatchObject({ code: 'not_found' })
  expect(await editor.call(api.trash)).toMatchObject([{ type: 'script', name: '要删的', from: project.name }])

  const target = { body: { type: 'script' as const, id: script.id } }
  await editor.call(api.restore, target)
  expect(await editor.call(api.scripts, { params: { id: project.id } })).toHaveLength(1)
  await expect(owner.call(api.purge, target)).rejects.toMatchObject({ code: 'not_found' })

  await editor.call(api.trashScript, { params: { id: script.id } })
  await expect(editor.call(api.purge, target)).rejects.toMatchObject({ code: 'forbidden' })
  await owner.call(api.purge, target)
  expect(await owner.call(api.trash)).toEqual([])
})

it('删除项目时里面的剧本一起进回收站，恢复时一起回来', async () => {
  const { owner, write, project } = await startTeam()
  const script = await write('一起走')
  await owner.call(api.trashProject, { params: { id: project.id } })
  await expect(owner.call(api.script, { params: { id: script.id } })).rejects.toMatchObject({ code: 'not_found' })
  expect(await owner.call(api.trash)).toMatchObject([{ type: 'project', name: '线上出游' }])
  await owner.call(api.restore, { body: { type: 'project', id: project.id } })
  expect(await owner.call(api.script, { params: { id: script.id } })).toMatchObject({ title: '一起走' })
})

it('已批准的剧本不能改名、不能删，所在的项目也不能删', async () => {
  const { owner, write, project, dataDir } = await startTeam()
  const script = await write('定稿')
  tamper(dataDir, "UPDATE scripts SET status = 'approved' WHERE id = ?", script.id)
  const params = { id: script.id }
  for (const attempt of [
    owner.call(api.updateScript, { params, body: { title: '改' } }),
    owner.call(api.trashScript, { params }),
    owner.call(api.trashProject, { params: { id: project.id } }),
  ]) {
    await expect(attempt).rejects.toMatchObject({ code: 'conflict' })
  }
})

it('只读身份能看能导出，不能新建和删除', async () => {
  const { invite, write, project } = await startTeam()
  const script = await write('给人看的')
  const viewer = await invite('阿青', 'viewer')
  expect(await viewer.call(api.script, { params: { id: script.id } })).toMatchObject({ title: '给人看的' })
  expect((await viewer.fetch(paths.excel(script.id))).status).toBe(200)
  await expect(viewer.call(api.createScript, { body: { projectId: project.id, title: '我的' } })).rejects.toMatchObject(
    { code: 'forbidden' },
  )
  await expect(viewer.call(api.trashScript, { params: { id: script.id } })).rejects.toMatchObject({ code: 'forbidden' })
})

it('Excel 一镜一行，每格一行标题带合计', async () => {
  const { owner, write } = await startTeam()
  const script = await write(
    '出门/回家',
    '每格 5s\n\n## A · 出门\n\n**1（2.0s · 特写）** 门开了。\n\n镜头：推近\n\n镜头：停住\n\n**2（未定）** 他走出来。',
  )
  const response = await owner.fetch(paths.excel(script.id))
  expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('出门/回家.xlsx'))
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await response.arrayBuffer())
  const sheet = workbook.worksheets[0]!
  const rows = [1, 2, 3, 4].map((row) => [1, 2, 3, 4, 5].map((column) => sheet.getCell(row, column).value ?? ''))
  expect(sheet.name).toBe('出门 回家')
  expect(rows).toEqual([
    ['镜号', '景别', '时长（秒）', '画面', '镜头'],
    Array(5).fill('A · 出门    合计 2.0 / 5.0 秒，1 镜没填时长'),
    [1, '特写', 2, '门开了。', '推近\n停住'],
    [2, '', '', '他走出来。', ''],
  ])
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run apps/server/test/scripts.test.ts
```

预期：失败，主机还没有这些接口，每一条都报 `RequestError`。

- [ ] **Step 3: 写项目接口**

新建 `apps/server/src/projects/routes.ts`：

```ts
import { api } from '@juben/contract'
import type { Project } from '@juben/contract'
import { newId } from '@juben/script'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount } from '../http.ts'
import type { App } from '../http.ts'
import type { Services } from '../services.ts'

const ok = { ok: true } as const

export async function requireProject(db: Db, id: string) {
  const project = await db.project.findFirst({ where: { id, deletedAt: null } })
  if (!project) throw notFound('项目')
  return project
}

export function projectRoutes(app: App, { db }: Services): void {
  mount(app, api.projects, async () => {
    const projects = await db.project.findMany({
      where: { deletedAt: null },
      include: { scripts: { where: { deletedAt: null }, select: { updatedAt: true } } },
    })
    return projects
      .map((project): Project => {
        const latest = Math.max(project.createdAt.getTime(), ...project.scripts.map((s) => s.updatedAt.getTime()))
        return {
          id: project.id,
          name: project.name,
          scriptCount: project.scripts.length,
          updatedAt: new Date(latest).toISOString(),
        }
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  })

  mount(app, api.createProject, async ({ body, session }) => {
    const createdAt = new Date()
    const project = await db.project.create({
      data: { id: newId(), name: body.name, createdById: session.user.id, createdAt },
    })
    return { id: project.id, name: project.name, scriptCount: 0, updatedAt: createdAt.toISOString() }
  })

  mount(app, api.renameProject, async ({ params, body }) => {
    await requireProject(db, params.id)
    await db.project.update({ where: { id: params.id }, data: { name: body.name } })
    return ok
  })

  mount(app, api.trashProject, async ({ params }) => {
    await requireProject(db, params.id)
    const approved = await db.script.count({
      where: { projectId: params.id, deletedAt: null, status: 'approved' },
    })
    if (approved > 0) throw new ApiError('conflict', `里面有 ${approved} 份已批准的剧本，要先退回草稿才能删除`)
    await db.project.update({ where: { id: params.id }, data: { deletedAt: new Date() } })
    return ok
  })
}
```

- [ ] **Step 4: 写分镜表 Excel**

新建 `apps/server/src/scripts/excel.ts`：

```ts
import { FIELD_KINDS, formatTotal, KIND_LABELS } from '@juben/script'
import type { Outline, OutlineSegment } from '@juben/script'

const HEADER = ['镜号', '景别', '时长（秒）', ...FIELD_KINDS.map((kind) => KIND_LABELS[kind])]
const WIDTHS = [8, 10, 12, 60, 36, 36, 30, 30]

/** 「A · 出门    合计 13.5 / 15.0 秒，1 镜没填时长」 */
function headline({ title, totalTenths, targetTenths, missing }: OutlineSegment): string {
  const note = missing > 0 ? `，${missing} 镜没填时长` : ''
  return `${title}    合计 ${formatTotal(totalTenths)} / ${formatTotal(targetTenths)} 秒${note}`
}

/** 分镜表：一镜一行，每格一行标题带合计。 */
export async function buildWorkbook(title: string, outline: Outline): Promise<Uint8Array> {
  // 这个组件比较大，用到时再加载，不拖慢启动。
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  // 工作表名不能含这些符号，也不能超过 31 个字。
  const sheet = workbook.addWorksheet(
    title
      .replace(/[\\/?*[\]:']/g, ' ')
      .slice(0, 31)
      .trim() || '分镜表',
    {
      views: [{ state: 'frozen', ySplit: 1 }],
    },
  )
  sheet.columns = WIDTHS.map((width) => ({ width }))
  sheet.addRow(HEADER).font = { bold: true }

  for (const segment of outline.segments) {
    const row = sheet.addRow([headline(segment)])
    sheet.mergeCells(row.number, 1, row.number, HEADER.length)
    row.font = { bold: true }
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } }
    for (const shot of segment.shots) {
      sheet.addRow([
        shot.no,
        shot.size ?? '',
        shot.seconds ?? '',
        ...FIELD_KINDS.map((kind) => shot.texts[kind].join('\n')),
      ])
    }
  }
  sheet.eachRow((row) => {
    row.alignment = { vertical: 'top', wrapText: true }
  })
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}
```

- [ ] **Step 5: 写剧本和回收站接口**

导入由主机识别并写入初始内容，页面不写。复制剧本时去掉原来的编号重新生成，复制出来的镜是新的镜。剧本内容先直接从数据库读，下一个任务改成有人开着就读内存里的。

新建 `apps/server/src/scripts/routes.ts`：

```ts
import { api, idSchema, paths } from '@juben/contract'
import type { Script as ScriptView } from '@juben/contract'
import {
  buildOutline,
  createScriptDoc,
  DEFAULT_TARGET_SECONDS,
  FORMAT_VERSION,
  importMarkdown,
  newId,
  readScriptDoc,
} from '@juben/script'
import type { JSONContent } from '@juben/script'
import * as Y from 'yjs'
import type { Script, User } from '../db/generated/client.ts'
import type { Db } from '../db/open.ts'
import { ApiError, notFound } from '../errors.ts'
import { mount, requireRole } from '../http.ts'
import type { App } from '../http.ts'
import { requireProject } from '../projects/routes.ts'
import type { Services } from '../services.ts'
import { buildWorkbook } from './excel.ts'

const ok = { ok: true } as const

const toView = (script: Script & { updatedBy: User }): ScriptView => ({
  id: script.id,
  projectId: script.projectId,
  title: script.title,
  status: script.status,
  defaultTarget: script.defaultTarget,
  segmentCount: script.segmentCount,
  shotCount: script.shotCount,
  totalTenths: script.totalTenths,
  updatedAt: script.updatedAt.toISOString(),
  updatedBy: script.updatedBy.name,
})

const live = { deletedAt: null, project: { deletedAt: null } }
const withEditor = { updatedBy: true }

async function requireScript(db: Db, id: string) {
  const script = await db.script.findFirst({ where: { id, ...live }, include: withEditor })
  if (!script) throw notFound('剧本')
  return script
}

function assertDraft(script: Script, action: string): void {
  if (script.status === 'approved') throw new ApiError('conflict', `已批准的剧本要先退回草稿才能${action}`)
}

/** 去掉原来的编号，写入时会重新生成。复制出来的镜是新的镜。 */
const withoutIds = (node: JSONContent): JSONContent => ({
  ...node,
  ...(node.attrs ? { attrs: { ...node.attrs, ...('id' in node.attrs ? { id: null } : {}) } } : {}),
  ...(node.content ? { content: node.content.map(withoutIds) } : {}),
})

export function scriptRoutes(app: App, { db }: Services): void {
  /** 剧本现在的内容。 */
  async function read(scriptId: string): Promise<Y.Doc> {
    const { state } = await db.scriptDoc.findUniqueOrThrow({ where: { scriptId } })
    const ydoc = new Y.Doc()
    Y.applyUpdate(ydoc, state)
    return ydoc
  }

  async function create(
    user: User,
    input: { projectId: string; title: string; defaultTarget: number; doc: JSONContent },
  ): Promise<ScriptView> {
    const ydoc = createScriptDoc(input.doc)
    const { segmentCount, shotCount, totalTenths } = buildOutline(readScriptDoc(ydoc), input.defaultTarget)
    const now = new Date()
    const script = await db.script.create({
      data: {
        id: newId(),
        projectId: input.projectId,
        title: input.title,
        defaultTarget: input.defaultTarget,
        createdById: user.id,
        createdAt: now,
        updatedById: user.id,
        updatedAt: now,
        segmentCount,
        shotCount,
        totalTenths,
        content: {
          create: { state: new Uint8Array(Y.encodeStateAsUpdate(ydoc)), format: FORMAT_VERSION, savedAt: now },
        },
      },
      include: withEditor,
    })
    return toView(script)
  }

  mount(app, api.scripts, async ({ params }) => {
    await requireProject(db, params.id)
    const scripts = await db.script.findMany({
      where: { projectId: params.id, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      include: withEditor,
    })
    return scripts.map(toView)
  })

  mount(app, api.script, async ({ params }) => toView(await requireScript(db, params.id)))

  mount(app, api.createScript, async ({ body, session }) => {
    await requireProject(db, body.projectId)
    const imported =
      body.markdown === undefined
        ? { defaultTarget: DEFAULT_TARGET_SECONDS, doc: { type: 'doc', content: [{ type: 'paragraph' }] } }
        : importMarkdown(body.markdown)
    return create(session.user, { ...body, defaultTarget: imported.defaultTarget, doc: imported.doc })
  })

  mount(app, api.updateScript, async ({ params, body, session }) => {
    const current = await requireScript(db, params.id)
    assertDraft(current, '修改')
    if (body.projectId) await requireProject(db, body.projectId)
    const script = await db.script.update({
      where: { id: params.id },
      data: { ...body, updatedAt: new Date(), updatedById: session.user.id },
      include: withEditor,
    })
    return toView(script)
  })

  mount(app, api.copyScript, async ({ params, session }) => {
    const source = await requireScript(db, params.id)
    const doc = withoutIds(readScriptDoc(await read(source.id)).toJSON() as JSONContent)
    return create(session.user, {
      projectId: source.projectId,
      title: `${source.title} 副本`,
      defaultTarget: source.defaultTarget,
      doc,
    })
  })

  mount(app, api.trashScript, async ({ params }) => {
    assertDraft(await requireScript(db, params.id), '删除')
    await db.script.update({ where: { id: params.id }, data: { deletedAt: new Date() } })
    return ok
  })

  mount(app, api.trash, async () => {
    const [projects, scripts] = await Promise.all([
      db.project.findMany({ where: { deletedAt: { not: null } } }),
      // 随项目一起删的剧本不单独列，恢复项目时一起回来。
      db.script.findMany({
        where: { deletedAt: { not: null }, project: { deletedAt: null } },
        include: { project: true },
      }),
    ])
    return [
      ...projects.map((p) => ({
        type: 'project' as const,
        id: p.id,
        name: p.name,
        from: null,
        deletedAt: p.deletedAt!.toISOString(),
      })),
      ...scripts.map((s) => ({
        type: 'script' as const,
        id: s.id,
        name: s.title,
        from: s.project.name,
        deletedAt: s.deletedAt!.toISOString(),
      })),
    ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
  })

  mount(app, api.restore, async ({ body }) => {
    const where = { id: body.id, deletedAt: { not: null } }
    const restored =
      body.type === 'project'
        ? await db.project.updateMany({ where, data: { deletedAt: null } })
        : await db.script.updateMany({ where, data: { deletedAt: null } })
    if (restored.count === 0) throw notFound(body.type === 'project' ? '项目' : '剧本')
    return ok
  })

  mount(app, api.purge, async ({ body }) => {
    const where = { id: body.id, deletedAt: { not: null } }
    const purged =
      body.type === 'project' ? await db.project.deleteMany({ where }) : await db.script.deleteMany({ where })
    if (purged.count === 0) throw notFound(body.type === 'project' ? '项目' : '剧本')
    return ok
  })

  app.get(paths.excel(':id'), async (c) => {
    requireRole(c.get('session'), 'viewer')
    const id = idSchema.safeParse(c.req.param('id'))
    if (!id.success) throw notFound('剧本')
    const script = await requireScript(db, id.data)
    const outline = buildOutline(readScriptDoc(await read(script.id)), script.defaultTarget)
    const workbook = await buildWorkbook(script.title, outline)
    return c.body(new Uint8Array(workbook), 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${script.title}.xlsx`)}`,
    })
  })
}
```

- [ ] **Step 6: 接到主机上**

修改 `apps/server/src/server.ts`：

```diff
--- a/apps/server/src/server.ts
+++ b/apps/server/src/server.ts
@@ -8,6 +8,8 @@
 import { guard, handleErrors } from './http.ts'
 import type { Env } from './http.ts'
 import { memberRoutes } from './members/routes.ts'
+import { projectRoutes } from './projects/routes.ts'
+import { scriptRoutes } from './scripts/routes.ts'
 import { readSetting, SETTINGS, writeSetting } from './services.ts'
 import type { Services } from './services.ts'
 
@@ -46,6 +48,8 @@
     guard(app, db)
     authRoutes(app, services)
     memberRoutes(app, services)
+    projectRoutes(app, services)
+    scriptRoutes(app, services)
     app.all('/api/*', (c) => c.json({ error: { code: 'not_found', message: '没有这个接口' } }, 404))
 
     const server = await new Promise<Server>((done, fail) => {
```

- [ ] **Step 7: 运行，确认通过**

运行：

```bash
pnpm vitest run apps/server/test/scripts.test.ts
```

预期：通过，显示 `Tests 9 passed (9)`。

- [ ] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(server): 项目、剧本、回收站和 Excel 导出"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
