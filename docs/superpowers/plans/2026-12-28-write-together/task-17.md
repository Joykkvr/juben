# Task 17: 故事板、换视图停在同一镜、导出

> 第 17 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 17 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 故事板每镜一张卡片，点一下回到分镜表那一镜；换视图停在同一镜；能导出 Markdown 和 Excel，复制一格。

**怎么验证：** `pnpm e2e`，新增 2 条。

**Files:**

- Create: `apps/web/src/script/board.tsx` — 故事板
- Create: `apps/web/src/script/export.ts` — 导出和复制 Markdown、下载 Excel
- Modify: `apps/web/e2e/editor.ts:6`
- Modify: `apps/web/src/script/editor/editor.ts:27,246`
- Modify: `apps/web/src/lib/files.ts:16`
- Modify: `apps/web/src/script/top-bar.tsx:1,18,20,95`
- Modify: `apps/web/src/script/tools.tsx:2,13,115,116,120-121,139,141,144-151`
- Modify: `apps/web/src/script/page.tsx:9-123`
- Test: `apps/web/e2e/views.spec.ts` — 换视图、故事板、导出

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/routes.ts
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}

// packages/script/src/markdown/export.ts
function exportMarkdown({ title, defaultTarget, doc }: ExportInput): string
function exportSegment(doc: JSONContent, segmentId: string, defaultTarget: number): string
interface ExportInput {
  title: string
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
function formatSeconds(seconds: number): string
function formatTotal(tenths: number): string

// apps/web/e2e/editor.ts
function openScript(page: Page, id: string, view: View = 'script'): Promise<void>
const shotAt: (page: Page, no: number) => Locator
const textOf: (target: Locator) => Promise<string>
type View = 'script' | 'table' | 'board'

// apps/web/e2e/host.ts
const test: TestType<{ host: Host }>
class Host {
  url: string
  readonly problems: string[]
  constructor(browser: Browser, dir: string)
  start(): Promise<void>
  stop(signal: NodeJS.Signals = 'SIGKILL'): Promise<void>
  pause(): void
  resume(): void
  stranger(): Promise<Person>
  owner(): Promise<Person>
  member(name: string, role: Role = 'editor'): Promise<Person>
  script(markdown: string, title = '出游'): Promise<string>
}
interface Person {
  page: Page
  call: ReturnType<typeof createClient>
}

// apps/web/e2e/samples.ts
const fixture: (no: 1 | 2 | 3) => Promise<string>

// apps/web/src/lib/api.ts
const messageOf: (error: unknown) => string
const request: (path: string, init?: RequestInit) => Promise<Response>

// apps/web/src/lib/cn.ts
const cn: (...inputs: ClassValue[]) => string

// apps/web/src/lib/files.ts
function copyText(text: string): boolean

// apps/web/src/script/editor/editor.ts
interface Opened {
  session: ScriptSession
  editor: ScriptEditor
}
class ScriptEditor {
  readonly editor: Editor
  readonly actions: Actions
  constructor(mount: HTMLElement, scroller: HTMLElement, session: ScriptSession, ui: EditorUi)
  setPicked(picked: ReadonlySet<string>): void
  setLayout(layout: Layout, kinds: readonly FieldKind[]): void
  reveal(id: string): void
  visibleBlock(): string | null
  destroy(): void
}
interface EditorUi extends Pick<BlockUi, 'openMenu'> {
  /** 别人正在写，操作被拦下。 */
  onBlocked(names: string[]): void
  onOutline(outline: Outline): void
  onPicked(picked: ReadonlySet<string>): void
}
```

- Produces: 无，后面的任务不引用这里的代码

---

- [ ] **Step 1: 写测试**

修改 `apps/web/e2e/editor.ts`：

```diff
--- a/apps/web/e2e/editor.ts
+++ b/apps/web/e2e/editor.ts
@@ -4,7 +4,7 @@
 
 export const editorOf = (page: Page): Locator => page.locator('.script-editor')
 
-type View = 'script' | 'table'
+type View = 'script' | 'table' | 'board'
 
 export async function openScript(page: Page, id: string, view: View = 'script'): Promise<void> {
   await page.goto(`/scripts/${id}?view=${view}`)
```

新建 `apps/web/e2e/views.spec.ts`：

```ts
import { readFile } from 'node:fs/promises'
import { openScript, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture } from './samples.ts'

test('换视图停在同一镜，故事板点卡片回到分镜表', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(3)))
  await page.getByRole('navigation', { name: '格' }).getByRole('button', { name: /^D/ }).click()
  await page.getByRole('button', { name: '分镜表' }).click()
  const top = (selector: string) =>
    page.locator(selector).evaluateAll((all) => {
      const seen = all.find((one) => one.getBoundingClientRect().bottom > 150)!
      return seen.textContent.replace(/\s/g, '').slice(0, 30)
    })
  const inTable = await textOf(page.locator('.shot').nth(16).locator('p').first())
  expect(inTable.length).toBeGreaterThan(10)
  await page.getByRole('button', { name: '故事板' }).click()
  await expect(page.locator('[data-board] h2')).toHaveCount(6)
  expect(await top('[data-board] section')).toMatch(/^[CD]/)
  const card = page.locator('[data-board] button[data-id]').last()
  const id = await card.getAttribute('data-id')
  await card.click()
  await expect(page).toHaveURL(/view=table/)
  expect(id).toHaveLength(16)
  await expect(shotAt(page, 34)).toBeInViewport()
})

test('导出 Markdown 和 Excel，复制一格', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(1), '样本/一'), 'table')
  const save = async (item: string) => {
    await page.getByRole('button', { name: '导出' }).click()
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: item }).click(),
    ])
    return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
  }
  const markdown = await save('导出 Markdown')
  expect(markdown.name).toBe('样本 一.md')
  expect(markdown.bytes.toString().match(/^\*\*\d+（/gm)).toHaveLength(31)
  const excel = await save('导出分镜表 Excel')
  expect([excel.name, excel.bytes.subarray(0, 2).toString()]).toEqual(['样本 一.xlsx', 'PK'])

  await page.locator('.segment').first().getByTitle('更多操作').click()
  await page.getByRole('menuitem', { name: '复制这一格的 Markdown' }).click()
  await expect(page.getByText('已复制')).toBeVisible()
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test views.spec -x
```

预期：失败，`1 failed`。要等几秒到半分钟。加了 `-x`，第一条不通过就停。

- [ ] **Step 3: 写故事板**

第一期只看不改。

新建 `apps/web/src/script/board.tsx`：

```tsx
import { paths } from '@juben/contract'
import { formatSeconds, formatTotal } from '@juben/script'
import type { Outline } from '@juben/script'
import { memo, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/cn.ts'

interface BoardProps {
  outline: Outline
  /** 打开时先滚到这一块。 */
  startAt: string | null
  onOpen: (shotId: string) => void
}

/** 故事板：每镜一张卡片。第一期只看不改，点卡片回到分镜表的那一镜。 */
export function Board({ outline, startAt, onOpen }: BoardProps) {
  const board = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (startAt) board.current!.querySelector(`[data-id="${startAt}"]`)?.scrollIntoView({ block: 'start' })
    // 只在打开时滚一次，以后内容变了不能把人拉走。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={board} data-board className="h-full overflow-auto px-6 pb-24">
      {outline.shotCount === 0 && (
        <p className="py-16 text-center text-muted-foreground">还没有镜头，先到「剧本」里写，或在「分镜表」里加</p>
      )}
      {outline.segments.map((segment) => (
        <section key={segment.id ?? 'ungrouped'} className="mb-6">
          <h2 data-id={segment.id} className="sticky top-0 z-10 flex gap-4 bg-background py-3 font-semibold">
            <span className="min-w-0 flex-1 truncate">{segment.title || '没有标题的格'}</span>
            <span
              className={cn(
                'text-[13px] font-normal tabular-nums',
                segment.status === 'mismatch' || segment.status === 'missing'
                  ? 'text-destructive'
                  : 'text-muted-foreground',
              )}
            >
              合计 {formatTotal(segment.totalTenths)} / {formatTotal(segment.targetTenths)} 秒
            </span>
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
            {segment.shots.map(({ id, no, seconds, size, images, texts }) => (
              <Card
                key={id}
                id={id}
                no={no}
                time={seconds === null ? '没填时长' : `${formatSeconds(seconds)} 秒`}
                size={size ?? ''}
                cover={images[0] ?? ''}
                text={texts.visual.join('\n')}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

interface CardProps {
  id: string
  no: number
  time: string
  size: string
  cover: string
  text: string
  onOpen: (shotId: string) => void
}

const Card = memo(function Card({ id, no, time, size, cover, text, onOpen }: CardProps) {
  return (
    <li>
      <button
        type="button"
        data-id={id}
        onClick={() => onOpen(id)}
        className="grid h-full w-full scroll-mt-12 content-start gap-2 rounded-lg border bg-card p-2.5 text-left hover:border-input"
      >
        <span className="grid aspect-video place-items-center overflow-hidden rounded-md bg-secondary text-[13px] text-muted-foreground">
          {cover ? (
            <img src={paths.thumbnail(cover)} alt="" loading="lazy" className="size-full object-contain" />
          ) : (
            '没有参考图'
          )}
        </span>
        <span className="flex gap-2 text-[13px] text-muted-foreground tabular-nums">
          <b className="text-foreground">{no}</b>
          {size && <span>{size}</span>}
          <span className="ml-auto">{time}</span>
        </span>
        <span className="line-clamp-4 text-[13px] leading-relaxed whitespace-pre-line">{text}</span>
      </button>
    </li>
  )
})

/** 故事板最上面看得见的那张卡片，换到别的视图时停在它那里。 */
export function topCard(): string | null {
  const board = document.querySelector('[data-board]')
  if (!board) return null
  const { top } = board.getBoundingClientRect()
  const cards = [...board.querySelectorAll<HTMLElement>('button[data-id]')]
  return cards.find((card) => card.getBoundingClientRect().bottom > top + 48)?.dataset.id ?? null
}
```

- [ ] **Step 4: 找出正在看的那一镜**

光标所在的镜看得见就用它，否则用最上面露出来的那一镜。

修改 `apps/web/src/script/editor/editor.ts`：

```diff
--- a/apps/web/src/script/editor/editor.ts
+++ b/apps/web/src/script/editor/editor.ts
@@ -25,6 +25,9 @@
   onOutline(outline: Outline): void
   onPicked(picked: ReadonlySet<string>): void
 }
+
+/** 分镜表的表头一直盖在最上面，高 36 像素。 */
+const TABLE_HEAD_HEIGHT = 36
 
 /** 剧本编辑器。剧本视图和分镜表是同一个编辑器，只换排版。 */
 export class ScriptEditor {
@@ -244,6 +247,26 @@
     if (pos !== null) (this.editor.view.nodeDOM(pos) as HTMLElement).scrollIntoView({ block: 'start' })
   }
 
+  /** 正在看的是哪一块：光标所在的那块看得见就用它，否则用最上面露出来的那块。换视图时靠它停在原处。 */
+  visibleBlock(): string | null {
+    const { state, view } = this.editor
+    const { $head } = state.selection
+    const area = this.scroller.getBoundingClientRect()
+    const top = area.top + (this.layout === 'table' ? TABLE_HEAD_HEIGHT : 0)
+    let topmost: string | null = null
+    let current: string | null = null
+    state.doc.forEach((node, pos) => {
+      const id = node.attrs.id as string | undefined
+      if (!id) return
+      const box = (view.nodeDOM(pos) as HTMLElement).getBoundingClientRect()
+      // 只露出一条边的不算。
+      if (box.bottom <= top + 12 || box.top >= area.bottom) return
+      topmost ??= id
+      if ($head.depth > 0 && $head.before(1) === pos) current = id
+    })
+    return current ?? topmost
+  }
+
   /** 分镜表里超过四行的先收起，标出哪些镜有「展开」按钮。等这一帧排好版再量。 */
   private measureSoon(): void {
     if (this.measuring || this.layout !== 'table') return
```

- [ ] **Step 5: 写导出**

Markdown 在页面里直接生成，刚写的字也在里面；Excel 由主机生成。

修改 `apps/web/src/lib/files.ts`：

```diff
--- a/apps/web/src/lib/files.ts
+++ b/apps/web/src/lib/files.ts
@@ -14,6 +14,13 @@
   return copied
 }
 
+export function download(name: string, data: Blob): void {
+  const url = URL.createObjectURL(data)
+  // 文件名里不能有这些符号。
+  Object.assign(document.createElement('a'), { href: url, download: name.replace(/[\\/:*?"<>|]/g, ' ') }).click()
+  setTimeout(() => URL.revokeObjectURL(url), 10_000)
+}
+
 /** 读文字文件。Windows 记事本存的旧文件可能是 GBK 编码，按 UTF-8 读不通时改用它。 */
 export async function readText(file: File): Promise<string> {
   const bytes = await file.arrayBuffer()
```

新建 `apps/web/src/script/export.ts`：

```ts
import { paths } from '@juben/contract'
import { exportMarkdown, exportSegment } from '@juben/script'
import type { JSONContent, OutlineSegment } from '@juben/script'
import { toast } from 'sonner'
import { messageOf, request } from '@/lib/api.ts'
import { copyText, download } from '@/lib/files.ts'
import type { Opened } from './editor/editor.ts'

const contentOf = ({ editor }: Opened) => editor.editor.state.doc.toJSON() as JSONContent
const markdownFile = (text: string) => new Blob([text], { type: 'text/markdown' })

function copy(text: string): void {
  if (copyText(text)) toast.success('已复制')
  else toast.error('复制失败，请用导出')
}

const wholeMarkdown = (opened: Opened): string => {
  const { title, defaultTarget } = opened.session.store.getState()
  return exportMarkdown({ title, defaultTarget, doc: contentOf(opened) })
}
export const copyWhole = (opened: Opened) => copy(wholeMarkdown(opened))
export const downloadWhole = (opened: Opened) =>
  download(`${opened.session.store.getState().title}.md`, markdownFile(wholeMarkdown(opened)))

const segmentMarkdown = (opened: Opened, id: string): string =>
  exportSegment(contentOf(opened), id, opened.session.store.getState().defaultTarget)
export const copySegment = (opened: Opened, id: string) => copy(segmentMarkdown(opened, id))
export const downloadSegment = (opened: Opened, { id, title }: OutlineSegment) =>
  download(`${opened.session.store.getState().title} ${title}.md`, markdownFile(segmentMarkdown(opened, id!)))

export async function downloadExcel({ session }: Opened, scriptId: string): Promise<void> {
  try {
    const response = await request(paths.excel(scriptId))
    download(`${session.store.getState().title}.xlsx`, await response.blob())
  } catch (error) {
    toast.error(messageOf(error))
  }
}
```

- [ ] **Step 6: 接到顶栏、菜单和页面上**

修改 `apps/web/src/script/top-bar.tsx`：

```diff
--- a/apps/web/src/script/top-bar.tsx
+++ b/apps/web/src/script/top-bar.tsx
@@ -1,4 +1,4 @@
-import { ArrowLeft01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
+import { ArrowLeft01Icon, Download01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
 import { api, scriptTitle, targetSeconds } from '@juben/contract'
 import { formatSeconds, parseSeconds } from '@juben/script'
 import { useQuery } from '@tanstack/react-query'
@@ -16,9 +16,10 @@
 import { cn } from '@/lib/cn.ts'
 import { formatClock } from '@/lib/format.ts'
 import type { Opened } from './editor/editor.ts'
+import { copyWhole, downloadExcel, downloadWhole } from './export.ts'
 import { isEditable } from './session.ts'
 
-export const VIEWS = { script: '剧本', table: '分镜表' } as const
+export const VIEWS = { script: '剧本', table: '分镜表', board: '故事板' } as const
 export type View = keyof typeof VIEWS
 
 /** 输入「12」「12.5 秒」都行。 */
@@ -93,6 +94,18 @@
       <div className="ml-auto flex items-center gap-2">
         <SaveStatus opened={opened} />
         <People opened={opened} />
+        <Menu
+          trigger={
+            <Button size="sm">
+              <Icon icon={Download01Icon} />
+              导出
+            </Button>
+          }
+        >
+          <MenuItem onSelect={() => downloadWhole(opened)}>导出 Markdown</MenuItem>
+          <MenuItem onSelect={() => copyWhole(opened)}>复制全文 Markdown</MenuItem>
+          <MenuItem onSelect={() => downloadExcel(opened, scriptId)}>导出分镜表 Excel</MenuItem>
+        </Menu>
         {isEditable(state) && (
           <Menu
             trigger={
```

修改 `apps/web/src/script/tools.tsx`：

```diff
--- a/apps/web/src/script/tools.tsx
+++ b/apps/web/src/script/tools.tsx
@@ -1,6 +1,6 @@
 import { Redo02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
 import { FIELD_KINDS, KIND_LABELS, SHOT_SIZES } from '@juben/script'
-import type { FieldKind, Outline } from '@juben/script'
+import type { FieldKind, Outline, OutlineSegment } from '@juben/script'
 import type { Command } from '@tiptap/pm/state'
 import { toast } from 'sonner'
 import { useStore } from 'zustand'
@@ -11,6 +11,7 @@
 import { usePreferences } from '@/lib/preferences.ts'
 import { headingToSegment, newSegment, toShots, whyNotToShots } from './editor/commands.ts'
 import type { Opened } from './editor/editor.ts'
+import { copySegment, downloadSegment } from './export.ts'
 import { isEditable } from './session.ts'
 
 /** 按下按钮时不抢走正文里的光标。 */
@@ -113,12 +114,13 @@
 
 /** 镜和格右边「…」的菜单。 */
 export function BlockMenu({ opened, outline, id, anchor, onClose }: BlockMenuProps) {
+  const canEdit = useStore(opened.session.store, isEditable)
   const { actions } = opened.editor
-  const isSegment = outline.segments.some((item) => item.id === id)
+  const segment = outline.segments.find((item) => item.id === id)
   return (
     <Menu anchor={anchor} onClose={onClose}>
-      {isSegment ? (
-        <SegmentItems opened={opened} id={id} />
+      {segment ? (
+        <SegmentItems opened={opened} segment={segment} canEdit={canEdit} />
       ) : (
         <>
           <MenuItem onSelect={() => actions.shift(id, -1)}>上移</MenuItem>
@@ -137,18 +139,26 @@
   )
 }
 
-function SegmentItems({ opened, id }: { opened: Opened; id: string }) {
+function SegmentItems({ opened, segment, canEdit }: { opened: Opened; segment: OutlineSegment; canEdit: boolean }) {
   const { actions } = opened.editor
+  const id = segment.id!
   return (
     <>
-      <MenuItem onSelect={() => actions.shiftSegment(id, -1)}>整格上移</MenuItem>
-      <MenuItem onSelect={() => actions.shiftSegment(id, 1)}>整格下移</MenuItem>
-      <MenuItem onSelect={() => actions.duplicate(actions.segmentIndexes(id))}>复制整格</MenuItem>
-      <MenuSeparator />
-      <MenuItem onSelect={() => actions.ungroup(id)}>取消这一格</MenuItem>
-      <MenuItem danger onSelect={() => removeBlocks(opened, actions.segmentIndexes(id), '一格')}>
-        删除整格和里面的镜
-      </MenuItem>
+      <MenuItem onSelect={() => copySegment(opened, id)}>复制这一格的 Markdown</MenuItem>
+      <MenuItem onSelect={() => downloadSegment(opened, segment)}>导出这一格</MenuItem>
+      {canEdit && (
+        <>
+          <MenuSeparator />
+          <MenuItem onSelect={() => actions.shiftSegment(id, -1)}>整格上移</MenuItem>
+          <MenuItem onSelect={() => actions.shiftSegment(id, 1)}>整格下移</MenuItem>
+          <MenuItem onSelect={() => actions.duplicate(actions.segmentIndexes(id))}>复制整格</MenuItem>
+          <MenuSeparator />
+          <MenuItem onSelect={() => actions.ungroup(id)}>取消这一格</MenuItem>
+          <MenuItem danger onSelect={() => removeBlocks(opened, actions.segmentIndexes(id), '一格')}>
+            删除整格和里面的镜
+          </MenuItem>
+        </>
+      )}
     </>
   )
 }
```

修改 `apps/web/src/script/page.tsx`：

```diff
--- a/apps/web/src/script/page.tsx
+++ b/apps/web/src/script/page.tsx
@@ -7,8 +7,10 @@
 import { Notice } from '@/components/notice.tsx'
 import { Button } from '@/components/ui/button.tsx'
 import { queryClient } from '@/lib/api.ts'
+import { cn } from '@/lib/cn.ts'
 import { useSignedIn } from '@/lib/me.ts'
 import { usePreferences } from '@/lib/preferences.ts'
+import { Board, topCard } from './board.tsx'
 import { columnsOf, visibleKinds } from './editor/columns.ts'
 import { ScriptEditor } from './editor/editor.ts'
 import type { Opened } from './editor/editor.ts'
@@ -53,10 +55,18 @@
   const hasDialogue = outline.segments.some(({ shots }) => shots.some(({ texts }) => texts.dialogue.length > 0))
   const kinds = useMemo(() => visibleKinds(columns, hasDialogue), [columns, hasDialogue])
 
-  const show = (next: View) => setParams({ view: next }, { replace: true })
+  // 换视图时停在同一镜。
+  const [anchor, setAnchor] = useState<string | null>(null)
+  const show = (next: View, at: string | null = view === 'board' ? topCard() : opened!.editor.visibleBlock()) => {
+    setAnchor(at)
+    setParams({ view: next }, { replace: true })
+  }
   useLayoutEffect(() => {
-    opened?.editor.setLayout(view, kinds)
+    if (opened && view !== 'board') opened.editor.setLayout(view, kinds)
   }, [opened, view, kinds])
+  useLayoutEffect(() => {
+    if (opened && anchor && view !== 'board') opened.editor.reveal(anchor)
+  }, [opened, view, anchor])
 
   return (
     <div className="relative flex h-full flex-col">
@@ -66,10 +76,11 @@
         <div className="h-24 border-b bg-panel" />
       )}
       <div className="relative min-h-0 flex-1">
-        <div ref={scroller} className="h-full overflow-auto">
+        <div ref={scroller} className={cn('h-full overflow-auto', view === 'board' && 'hidden')}>
           {view === 'table' && <TableHead kinds={kinds} />}
           <div ref={mount} />
         </div>
+        {view === 'board' && <Board outline={outline} startAt={anchor} onOpen={(shotId) => show('table', shotId)} />}
         {opened && view === 'table' && <BatchBar opened={opened} outline={outline} picked={picked} />}
       </div>
       <footer className="flex h-8 shrink-0 items-center border-t bg-panel px-4 text-[13px] text-muted-foreground tabular-nums">
@@ -107,21 +118,26 @@
   view: View
   outline: Outline
   kinds: readonly FieldKind[]
-  onView: (view: View) => void
+  onView: (view: View, at?: string | null) => void
 }
 
 /** 正文上面的几行：顶栏、提示、格标签和工具。 */
 function Chrome({ opened, scriptId, view, outline, kinds, onView }: ChromeProps) {
   const state = useStore(opened.session.store)
   const canEdit = isEditable(state)
+  const open = (blockId: string) => {
+    if (view === 'board')
+      document.querySelector(`[data-board] [data-id="${blockId}"]`)?.scrollIntoView({ block: 'start' })
+    else opened.editor.reveal(blockId)
+  }
   return (
     <>
       <TopBar scriptId={scriptId} opened={opened} view={view} onView={onView} />
       <Banner opened={opened} />
       <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
-        <SegmentTabs outline={outline} onOpen={(blockId) => opened.editor.reveal(blockId)} />
+        <SegmentTabs outline={outline} onOpen={open} />
         {view === 'table' && <ColumnMenu kinds={kinds} />}
-        {canEdit && <EditTools opened={opened} />}
+        {canEdit && view !== 'board' && <EditTools opened={opened} />}
         {state.phase === 'ready' && !state.canEdit && <span className="text-[13px] text-muted-foreground">只读</span>}
       </div>
     </>
```

- [ ] **Step 7: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test views.spec
```

预期：通过，显示 `2 passed`。

- [ ] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 故事板、换视图和导出"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
