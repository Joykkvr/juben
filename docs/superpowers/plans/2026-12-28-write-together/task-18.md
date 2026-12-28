# Task 18: 参考图和粘贴

> 第 18 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 18 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 每镜能放几张参考图，支持选文件、拖入、粘贴，拖动换顺序；粘贴带镜头标记的文字时，先问按镜头导入还是按普通文字粘贴。

**怎么验证：** `pnpm e2e`，新增 4 条。

**Files:**

- Create: `apps/web/src/script/images.ts` — 上传参考图、做缩略图
- Create: `apps/web/src/script/images-dialog.tsx` — 一镜的参考图弹窗
- Create: `apps/web/src/script/editor/paste.ts` — 粘贴：认镜头标记、图片、旧格式
- Modify: `apps/web/src/script/editor/actions.ts:1,129`
- Modify: `apps/web/src/script/editor/commands.ts:1,199`
- Modify: `apps/web/src/script/editor/editor.ts:17,21,53,108,137`
- Modify: `apps/web/src/script/editor/columns.ts:14`
- Modify: `apps/web/src/script/editor/dom.ts:16`
- Modify: `apps/web/src/script/editor/views.ts:1,11,103,121,141,172,177`
- Modify: `apps/web/src/styles/editor.css:187,210,267,361`
- Modify: `apps/web/src/script/tools.tsx:111,115,130`
- Modify: `apps/web/src/script/page.tsx:1-193`
- Modify: `apps/web/src/main.tsx:4`
- Test: `apps/web/e2e/images.spec.ts` — 参考图
- Test: `apps/web/e2e/paste.spec.ts` — 粘贴带镜头标记的文字

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/client.ts
class RequestError extends Error {
  readonly code: ErrorCode | 'offline'
  constructor(code: ErrorCode | 'offline', message: string)
}

// packages/contract/src/routes.ts
const IMAGE_TYPES: readonly ['image/png', 'image/jpeg', 'image/webp']
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}
const assetSchema = z.object({ id: z.string(), width: z.number(), height: z.number() })
const MAX_IMAGE_BYTES: number

// packages/script/src/blocks.ts
function addImages(content: Y.XmlFragment, index: number, assetIds: readonly string[], at = Infinity): void
function removeImage(content: Y.XmlFragment, index: number, assetId: string): void

// packages/script/src/kinds.ts
function toKind(value: unknown): FieldKind
type FieldKind = (typeof FIELD_KINDS)[number]

// packages/script/src/markdown/import.ts
function importInto(markdown: string, scriptDefault: number): JSONContent[]

// packages/script/src/markdown/syntax.ts
function matchShotMarker(line: string): ShotMarker | null
interface ShotMarker {
  seconds: number | null
  /** undefined 表示标记里没写景别，要从文字里认；null 表示写明了「无」。 */
  size: ShotSize | null | undefined
  /** 和标记写在同一行的内容。 */
  rest: string
}

// packages/script/src/outline.ts
interface OutlineShot extends ShotContent {
  /** 镜号，每格从 1 开始，由位置算出来，不存进文档。 */
  no: number
  /** 在编辑器文档里的位置。 */
  pos: number
  segmentIndex: number
}
interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
}

// apps/web/e2e/editor.ts
function openScript(page: Page, id: string, view: View = 'script'): Promise<void>
const shotAt: (page: Page, no: number) => Locator
function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void>
const editorOf: (page: Page) => Locator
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
const small: (...groups: string[]) => string

// apps/web/src/components/ui/button.tsx
function Button({ className, variant, size, asChild, ...props }: ButtonProps): JSX.Element
type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }

// apps/web/src/components/ui/dialog.tsx
const Dialog: ({ open, onClose, title, description, className, children }: DialogProps) => JSX.Element
const DialogActions: ({ children }: { children: ReactNode }) => JSX.Element
interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  className?: string
  children?: ReactNode
}

// apps/web/src/components/ui/icon.tsx
const Icon: ({ icon, size = 16 }: { icon: IconSvgElement; size?: number }) => JSX.Element

// apps/web/src/lib/api.ts
const request: (path: string, init?: RequestInit) => Promise<Response>
const messageOf: (error: unknown) => string

// apps/web/src/lib/cn.ts
const cn: (...inputs: ClassValue[]) => string

// apps/web/src/script/editor/commands.ts
const shotAround: ($pos: ResolvedPos) => PMNode | null
function toFields(schema: Schema, content: Fragment, kind: FieldKind): PMNode[]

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
interface EditorUi extends PasteUi, Pick<BlockUi, 'openMenu' | 'openImages'> {
  /** 别人正在写，操作被拦下。 */
  onBlocked(names: string[]): void
  onOutline(outline: Outline): void
  onPicked(picked: ReadonlySet<string>): void
}

// apps/web/src/script/session.ts
const isEditable: ({ phase, online, canEdit }: SessionState) => boolean
interface SessionState {
  /** 打开中、可以用、已经被删除、读不出来。 */
  phase: 'opening' | 'ready' | 'gone' | 'broken'
  online: boolean
  canEdit: boolean
  /** 主机升级后：reload 可以直接刷新；locked 表示剧本格式变了，要先抄走没送到的内容。 */
  upgrade: 'none' | 'reload' | 'locked'
  title: string
  defaultTarget: number
  save: SaveState
  /** 其他正开着这份剧本的窗口。 */
  others: Presence[]
}
type SaveState = { state: 'saving' } | { state: 'saved'; at: Date } | { state: 'failed'; reason: string }
```

- Produces: 无，后面的任务不引用这里的代码

---

- [ ] **Step 1: 写测试**

新建 `apps/web/e2e/images.spec.ts`：

```ts
import type { Page } from '@playwright/test'
import { openScript, shotAt } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

/** 在页面里现画一张图，省得往仓库里放图片。 */
const picture = async (page: Page, name: string, color: string, type = 'image/png') => {
  const base64 = await page.evaluate(
    ([fill, mime]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
      const context = canvas.getContext('2d')!
      context.fillStyle = fill!
      context.fillRect(0, 0, 900, 600)
      return canvas.toDataURL(mime).split(',')[1]!
    },
    [color, type],
  )
  return { name, mimeType: type, buffer: Buffer.from(base64, 'base64') }
}

test('加参考图、换顺序、删掉；故事板用第一张当封面', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  const button = shotAt(page, 1).locator('.shot-images')
  await button.click()
  await page
    .getByLabel('选参考图')
    .setInputFiles([await picture(page, '红.png', '#c00'), await picture(page, '蓝.webp', '#00c', 'image/webp')])
  const thumbnails = page.getByRole('dialog').getByRole('img')
  await expect(thumbnails).toHaveCount(2)
  const order = () => thumbnails.evaluateAll((all) => all.map((one) => (one as HTMLImageElement).src))
  const [red, blue] = await order()

  await thumbnails.nth(1).dragTo(thumbnails.nth(0))
  await expect.poll(order).toEqual([blue, red])
  await page.getByRole('button', { name: '删掉参考图 2' }).click()
  await expect(thumbnails).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(button).toHaveText('1')

  await page.getByRole('button', { name: '故事板' }).click()
  const cover = page.locator('[data-board] img')
  await expect(cover).toHaveCount(1)
  expect(await cover.evaluate((one: HTMLImageElement) => [one.src, one.naturalWidth])).toEqual([blue, 480])
})

test('不是图片或已经损坏时说明原因，不留半成品', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')), 'table')
  await shotAt(page, 1).locator('.shot-images').click()
  const picker = page.getByLabel('选参考图')
  await picker.setInputFiles({ name: '说明.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
  await expect(page.getByText('参考图只支持 PNG、JPEG、WebP')).toBeVisible()
  await picker.setInputFiles({ name: '坏的.png', mimeType: 'image/png', buffer: Buffer.from('不是图片') })
  await expect(page.getByText('「坏的.png」打不开')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('img')).toHaveCount(0)
})

test('拖一张图片到某一镜上，就放进那一镜', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  const { buffer } = await picture(page, '绿.png', '#0a0')
  const box = (await shotAt(page, 2).locator('p').first().boundingBox())!
  await page.evaluate(
    ([base64, x, y]) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], '绿.png', { type: 'image/png' }))
      const at = { clientX: x, clientY: y }
      document
        .elementFromPoint(at.clientX, at.clientY)!
        .dispatchEvent(new DragEvent('drop', { ...at, dataTransfer: data, bubbles: true, cancelable: true }))
    },
    [buffer.toString('base64'), box.x + 5, box.y + 5] as const,
  )
  await expect(shotAt(page, 2).locator('.shot-images')).toHaveText('1')
  await expect(shotAt(page, 1).locator('.shot-images')).toHaveText('')
})
```

新建 `apps/web/e2e/paste.spec.ts`：

```ts
import { caret, editorOf, openScript } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('粘贴带镜头标记的文字，先问怎么处理', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script('开头'))
  const paste = async () => {
    await caret(editorOf(page).locator('p', { hasText: '开头' }))
    await page.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      const target = document.querySelector('.script-editor')!
      target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, small('甲乙'))
  }
  await paste()
  await page.getByRole('button', { name: '按普通文字粘贴' }).click()
  await expect(editorOf(page)).toContainText('1（3s）')
  await expect(page.locator('.shot')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()

  await paste()
  await page.getByRole('button', { name: '按镜头导入' }).click()
  await expect(page.locator('.shot')).toHaveCount(2)
  await expect(page.locator('.segment-title')).toHaveText('A · 第1格')
  await expect(editorOf(page)).toContainText('开头')
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test images.spec paste.spec -x
```

预期：失败，`1 failed`。要等几秒到半分钟。加了 `-x`，第一条不通过就停。

- [ ] **Step 3: 写上传和缩略图**

缩略图在页面里做好一起传。JPEG 没有透明，抠好的角色图先垫白底，不然会变成黑底。

新建 `apps/web/src/script/images.ts`：

```ts
import { assetSchema, IMAGE_TYPES, MAX_IMAGE_BYTES, paths, RequestError } from '@juben/contract'
import { request } from '@/lib/api.ts'

/** 缩略图最长边，够故事板的卡片用。 */
const THUMBNAIL_EDGE = 480

function thumbnailOf(bitmap: ImageBitmap): Promise<Blob> {
  const scale = Math.min(1, THUMBNAIL_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  // JPEG 没有透明，抠好的角色图垫白底，否则会变成黑底。
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('生成缩略图失败'))), 'image/jpeg', 0.85),
  )
}

/** 上传一张参考图，返回它的编号。缩略图在页面里做好一起传，主机不需要图像处理组件。 */
export async function uploadImage(file: File): Promise<string> {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    throw new RequestError('unsupported', '参考图只支持 PNG、JPEG、WebP')
  }
  if (file.size > MAX_IMAGE_BYTES) throw new RequestError('too_large', '单张参考图不能超过 20 MB')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new RequestError('unsupported', `「${file.name}」打不开，文件可能坏了`)
  })
  const form = new FormData()
  form.set('image', file)
  form.set('thumbnail', await thumbnailOf(bitmap))
  form.set('width', String(bitmap.width))
  form.set('height', String(bitmap.height))
  const response = await request(paths.assets, { method: 'POST', body: form })
  return assetSchema.parse(await response.json()).id
}
```

- [ ] **Step 4: 写参考图弹窗**

新建 `apps/web/src/script/images-dialog.tsx`：

```tsx
import { Add01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { IMAGE_TYPES, paths } from '@juben/contract'
import type { OutlineShot } from '@juben/script'
import { useRef, useState } from 'react'
import { useStore } from 'zustand'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { cn } from '@/lib/cn.ts'
import type { Opened } from './editor/editor.ts'
import { imagesIn } from './editor/paste.ts'
import { isEditable } from './session.ts'

interface ImagesDialogProps {
  opened: Opened
  shot: OutlineShot
  onAdd: (files: File[]) => void
  onClose: () => void
}

/** 一镜的参考图：加、删、拖动换顺序。第一张是故事板封面。 */
export function ImagesDialog({ opened, shot, onAdd, onClose }: ImagesDialogProps) {
  const { actions } = opened.editor
  const canEdit = useStore(opened.session.store, isEditable)
  const picker = useRef<HTMLInputElement>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  return (
    <Dialog
      open
      onClose={onClose}
      title={`第 ${shot.no} 镜的参考图`}
      description={
        canEdit ? '可以拖进来、粘贴或选文件，单张不超过 20 MB。拖动图片换顺序，第一张用作故事板封面。' : undefined
      }
      className="max-w-2xl"
    >
      <div
        className="grid gap-3"
        onPaste={(event) => canEdit && onAdd(imagesIn(event.clipboardData))}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          if (canEdit) onAdd(imagesIn(event.dataTransfer))
        }}
      >
        {shot.images.length === 0 && !canEdit && <p className="text-muted-foreground">没有参考图</p>}
        <ul className="grid grid-cols-3 gap-3">
          {shot.images.map((id, index) => (
            <li
              key={id}
              draggable={canEdit}
              onDragStart={() => setDragged(id)}
              onDragEnd={() => setDragged(null)}
              onDrop={(event) => {
                if (!dragged) return
                event.stopPropagation()
                event.preventDefault()
                if (dragged !== id) actions.moveImage(shot.id, dragged, index)
              }}
              className={cn('relative rounded-md border bg-secondary', dragged === id && 'opacity-40')}
            >
              <a href={paths.asset(id)} target="_blank" rel="noreferrer" draggable={false}>
                <img
                  src={paths.thumbnail(id)}
                  alt={`参考图 ${index + 1}`}
                  draggable={false}
                  className="aspect-square w-full rounded-md object-contain"
                />
              </a>
              {canEdit && (
                <Button
                  size="icon"
                  variant="secondary"
                  aria-label={`删掉参考图 ${index + 1}`}
                  className="absolute top-1.5 right-1.5 size-7 bg-card"
                  onClick={() => actions.removeImage(shot.id, id)}
                >
                  <Icon icon={Cancel01Icon} size={14} />
                </Button>
              )}
            </li>
          ))}
          {canEdit && (
            <li>
              <button
                type="button"
                onClick={() => picker.current!.click()}
                className="grid aspect-square w-full place-content-center justify-items-center gap-1 rounded-md border border-dashed border-input text-[13px] text-muted-foreground hover:bg-secondary"
              >
                <Icon icon={Add01Icon} size={20} />
                选图片
              </button>
              <input
                ref={picker}
                type="file"
                hidden
                multiple
                aria-label="选参考图"
                accept={IMAGE_TYPES.join(',')}
                onChange={(event) => {
                  onAdd([...(event.target.files ?? [])])
                  event.target.value = ''
                }}
              />
            </li>
          )}
        </ul>
      </div>
    </Dialog>
  )
}
```

- [ ] **Step 5: 加上放图、换顺序和插入镜头**

修改 `apps/web/src/script/editor/actions.ts`：

```diff
--- a/apps/web/src/script/editor/actions.ts
+++ b/apps/web/src/script/editor/actions.ts
@@ -1,5 +1,5 @@
 import type { Person } from '@juben/contract'
-import { contentOf, copyBlocks, removeBlocks, setOnBlocks } from '@juben/script'
+import { addImages, contentOf, copyBlocks, removeBlocks, removeImage, setOnBlocks } from '@juben/script'
 import type { ShotSize } from '@juben/script'
 import { TextSelection } from '@tiptap/pm/state'
 import type { EditorView } from '@tiptap/pm/view'
@@ -127,6 +127,26 @@
     this.edit(() => setOnBlocks(this.content, this.indexesOf(ids), 'size', size))
   }
 
+  addImages(shotId: string, assetIds: string[]): void {
+    const [index] = this.indexesOf([shotId])
+    if (index !== undefined) this.edit(() => addImages(this.content, index, assetIds))
+  }
+
+  removeImage(shotId: string, assetId: string): void {
+    const [index] = this.indexesOf([shotId])
+    if (index !== undefined) this.edit(() => removeImage(this.content, index, assetId))
+  }
+
+  /** 让这张图排到第 at 张。 */
+  moveImage(shotId: string, assetId: string, at: number): void {
+    const [index] = this.indexesOf([shotId])
+    if (index === undefined) return
+    this.edit(() => {
+      removeImage(this.content, index, assetId)
+      addImages(this.content, index, [assetId], at)
+    })
+  }
+
   addShotAfter(id: string): void {
     const pos = posOf(this.view.state.doc, id)
     if (pos === null || !this.view.editable) return
```

修改 `apps/web/src/script/editor/commands.ts`：

```diff
--- a/apps/web/src/script/editor/commands.ts
+++ b/apps/web/src/script/editor/commands.ts
@@ -1,4 +1,4 @@
-import { DEFAULT_KINDS, FIELD_KINDS, toKind } from '@juben/script'
+import { DEFAULT_KINDS, FIELD_KINDS, importInto, toKind } from '@juben/script'
 import type { FieldKind } from '@juben/script'
 import { Fragment } from '@tiptap/pm/model'
 import type { Node as PMNode, ResolvedPos, Schema } from '@tiptap/pm/model'
@@ -195,6 +195,16 @@
   for (const [from, to] of ranges.reverse()) tr.delete(from, to)
   tr.delete($from.pos, $from.end())
   return insertShot(tr, tr.mapping.map(after), createShot(state.schema, {}, tail))
+}
+
+/** 把带镜头标记的文字放进来：光标在空段落就替换它，否则放在所在内容块的后面。 */
+export function insertImported(state: EditorState, markdown: string, scriptDefault: number): Transaction {
+  const { $to } = state.selection
+  const nodes = importInto(markdown, scriptDefault).map((json) => state.schema.nodeFromJSON(json))
+  const isBlank = $to.depth === 1 && $to.parent.type.name === 'paragraph' && $to.parent.content.size === 0
+  const at = isBlank ? $to.before(1) : afterBlock($to)
+  const tr = state.tr.replaceWith(at, afterBlock($to), nodes)
+  return tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView()
 }
 
 /** 标题设为格，格变回标题。 */
```

- [ ] **Step 6: 写粘贴和拖入**

在镜里粘贴几段文字时，每段变成同一类的一段，不会跑到镜外面去。

新建 `apps/web/src/script/editor/paste.ts`：

```ts
import { IMAGE_TYPES } from '@juben/contract'
import { matchShotMarker, toKind } from '@juben/script'
import { Fragment, Slice } from '@tiptap/pm/model'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { shotAround, toFields } from './commands.ts'

export interface PasteUi {
  /** 粘贴的文字里有镜头标记，问一下怎么处理。 */
  askShots(text: string): void
  /** 图片放进这一镜。 */
  addImages(shotId: string, files: File[]): void
}

export const imagesIn = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter((file) => (IMAGE_TYPES as readonly string[]).includes(file.type))

const hasMarkers = (text: string): boolean => text.split('\n').some((line) => matchShotMarker(line.trim()) !== null)

/** 按普通文字粘贴时用，跳过询问。 */
let asPlain = false
export function pastePlain(view: EditorView, text: string): void {
  asPlain = true
  try {
    view.pasteText(text)
  } finally {
    asPlain = false
  }
}

export const pastePlugin = (ui: PasteUi): Plugin =>
  new Plugin({
    props: {
      handlePaste(view, event, slice) {
        const shot = shotAround(view.state.selection.$from)
        const images = imagesIn(event.clipboardData)
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (images.length > 0 && !text) {
          if (shot) ui.addImages(String(shot.attrs.id), images)
          return true
        }
        const copiedHere = event.clipboardData?.getData('text/html').includes('data-pm-slice') ?? false
        if (!asPlain && !copiedHere && hasMarkers(text)) {
          ui.askShots(text)
          return true
        }
        return pasteIntoField(view, slice)
      },
    },
  })

/** 图片拖到哪一镜上就放进哪一镜，落在按钮和输入框上也算。这些控件不归编辑器管，所以直接监听网页事件。 */
export function dropImage(view: EditorView, event: DragEvent, ui: PasteUi): void {
  const images = imagesIn(event.dataTransfer)
  const dom = (event.target as Element).closest('.shot')
  if (images.length === 0 || !dom) return
  event.preventDefault()
  const shot = shotAround(view.state.doc.resolve(view.posAtDOM(dom, 0)))
  if (shot) ui.addImages(String(shot.attrs.id), images)
}

/** 在镜里粘贴多段文字：每段变成同一类的一段，不跑到镜外面去。整镜的内容照常粘贴。 */
function pasteIntoField(view: EditorView, slice: Slice): boolean {
  const { $from, $to } = view.state.selection
  if ($from.parent.type.name !== 'field' || !$from.sameParent($to)) return false
  const lines: PMNode[] = []
  let hasShot = false
  slice.content.descendants((node) => {
    if (node.type.name === 'shot' && slice.openStart === 0) hasShot = true
    if (!node.isTextblock) return true
    lines.push(...toFields(view.state.schema, node.content, toKind($from.parent.attrs.kind)))
    return false
  })
  if (hasShot || lines.length === 0) return false
  view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(lines), 1, 1)).scrollIntoView())
  return true
}
```

修改 `apps/web/src/script/editor/editor.ts`：

```diff
--- a/apps/web/src/script/editor/editor.ts
+++ b/apps/web/src/script/editor/editor.ts
@@ -15,11 +15,13 @@
 import { startDrag } from './drag.ts'
 import { idsPlugin, isFromCollab, writersPlugin } from './guards.ts'
 import { kindLabelRule, shotMarkerRule } from './input-rules.ts'
+import { dropImage, pastePlugin } from './paste.ts'
+import type { PasteUi } from './paste.ts'
 import { SegmentView, ShotView, tabToCell, writingTarget } from './views.ts'
 import type { BlockUi } from './views.ts'
 import { WritingMarks } from './writing.ts'
 
-export interface EditorUi extends Pick<BlockUi, 'openMenu'> {
+export interface EditorUi extends PasteUi, Pick<BlockUi, 'openMenu' | 'openImages'> {
   /** 别人正在写，操作被拦下。 */
   onBlocked(names: string[]): void
   onOutline(outline: Outline): void
@@ -51,6 +53,7 @@
     this.writing = new WritingMarks((ids) => session.setPresence('writing', ids))
     const blockUi: BlockUi = {
       openMenu: (id, anchor) => ui.openMenu(id, anchor),
+      openImages: (id, anchor) => ui.openImages(id, anchor),
       visibleKinds: () => this.kinds,
       pick: (id, picked, range) => this.pick(id, picked, range),
       startDrag: (id, event) => this.drag(id, event),
@@ -106,6 +109,8 @@
     this.followSession()
     this.followPointer()
     this.followInputMethod()
+    // 赶在编辑器自己处理之前，否则它会把图片当成文字来粘贴。
+    this.editor.view.dom.addEventListener('drop', (event) => dropImage(this.editor.view, event, ui), { capture: true })
     const resize = new ResizeObserver(() => this.measureSoon())
     resize.observe(mount)
     this.cleanups.push(() => resize.disconnect())
@@ -135,7 +140,12 @@
         'Alt-ArrowDown': shift(1),
       }),
       addInputRules: () => [shotMarkerRule(), kindLabelRule(layout)],
-      addProseMirrorPlugins: () => [blocksPlugin(), idsPlugin(), writersPlugin((names) => this.ui.onBlocked(names))],
+      addProseMirrorPlugins: () => [
+        blocksPlugin(),
+        idsPlugin(),
+        writersPlugin((names) => this.ui.onBlocked(names)),
+        pastePlugin(this.ui),
+      ],
     })
   }
 
```

- [ ] **Step 7: 加上参考图那一列**

修改 `apps/web/src/script/editor/columns.ts`：

```diff
--- a/apps/web/src/script/editor/columns.ts
+++ b/apps/web/src/script/editor/columns.ts
@@ -12,7 +12,7 @@
 /** 分镜表的列宽。表头和每一行都用它，所以对得齐。 */
 export const columnsOf = (kinds: readonly FieldKind[]): string =>
   [
-    '[pick] 56px [no] 40px [size] 84px [seconds] 84px',
+    '[pick] 56px [no] 40px [image] 64px [size] 84px [seconds] 84px',
     ...kinds.map((kind) => `[${kind}] ${WIDTHS[kind]}`),
     '[more] 36px',
   ].join(' ')
```

修改 `apps/web/src/script/editor/dom.ts`：

```diff
--- a/apps/web/src/script/editor/dom.ts
+++ b/apps/web/src/script/editor/dom.ts
@@ -14,7 +14,8 @@
 const GRIP = 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01'
 const MORE = 'M5 12h.01M12 12h.01M19 12h.01'
 const PLUS = 'M12 5v14M5 12h14'
-const ICONS = { grip: GRIP, more: MORE, plus: PLUS }
+const IMAGE = 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4'
+const ICONS = { grip: GRIP, more: MORE, plus: PLUS, image: IMAGE }
 
 export function icon(name: keyof typeof ICONS): SVGSVGElement {
   const ns = 'http://www.w3.org/2000/svg'
```

修改 `apps/web/src/script/editor/views.ts`：

```diff
--- a/apps/web/src/script/editor/views.ts
+++ b/apps/web/src/script/editor/views.ts
@@ -1,3 +1,4 @@
+import { paths } from '@juben/contract'
 import { FIELD_KINDS, formatSeconds, KIND_LABELS, parseSeconds, readShot, SHOT_SIZES } from '@juben/script'
 import type { FieldKind } from '@juben/script'
 import type { Node as PMNode } from '@tiptap/pm/model'
@@ -9,6 +10,7 @@
 /** 镜和格上的按钮点了以后做什么，由页面提供。 */
 export interface BlockUi {
   openMenu(id: string, anchor: HTMLElement): void
+  openImages(id: string, anchor: HTMLElement): void
   pick(id: string, picked: boolean, range: boolean): void
   startDrag(id: string, event: PointerEvent): void
   addShotAfter(id: string): void
@@ -101,6 +103,7 @@
   readonly dom: HTMLElement
   readonly contentDOM = h('div', { className: 'shot-body' })
   private readonly pickBox = h('input', { type: 'checkbox', ariaLabel: '勾选这一镜' })
+  private readonly images = h('button', { type: 'button', className: 'shot-images' })
   private readonly size = h('select', { className: 'shot-size', ariaLabel: '景别' })
   private readonly seconds = this.secondsInput('seconds', '时长，秒')
   private readonly ui: BlockUi
@@ -119,6 +122,7 @@
     this.pickBox.addEventListener('click', (event) => ui.pick(this.id, this.pickBox.checked, event.shiftKey))
     const more = h('button', { type: 'button', className: 'block-more', title: '更多操作' }, icon('more'))
     more.addEventListener('click', () => ui.openMenu(this.id, more))
+    this.images.addEventListener('click', () => ui.openImages(this.id, this.images))
     this.size.addEventListener('focus', () => this.fillSizes())
     this.size.addEventListener('pointerdown', () => this.fillSizes())
     this.size.addEventListener('change', () => {
@@ -139,6 +143,7 @@
         h('span', { className: 'shot-pick' }, grip, this.pickBox),
         this.size,
         h('span', { className: 'shot-seconds' }, this.seconds),
+        this.images,
         more,
       ),
       // 底格放在正文前面，这样正文盖在上面，点到文字时是编辑器在处理。
@@ -170,11 +175,19 @@
   }
 
   protected render(): void {
-    const { size } = readShot(this.node)
+    const { size, images } = readShot(this.node)
     // 下拉框平时只放当前这一个选项，几百镜时能少建几千个元素。
     this.size.replaceChildren(h('option', { value: size ?? '', textContent: size ?? '景别' }))
     this.size.classList.toggle('is-blank', size === null)
     this.refreshSeconds(this.seconds, 'seconds')
+    const [cover] = images
+    const thumbnail = cover ? h('img', { src: paths.thumbnail(cover), alt: '', loading: 'lazy' }) : icon('image')
+    this.images.replaceChildren(
+      thumbnail,
+      ...(images.length > 0 ? [h('span', { textContent: String(images.length) })] : []),
+    )
+    this.images.title = images.length > 0 ? `${images.length} 张参考图` : '加参考图'
+    this.images.classList.toggle('is-blank', images.length === 0)
   }
 
   private fillSizes(): void {
```

修改 `apps/web/src/styles/editor.css`：

```diff
--- a/apps/web/src/styles/editor.css
+++ b/apps/web/src/styles/editor.css
@@ -185,7 +185,7 @@
     stroke-linecap: round;
     stroke-linejoin: round;
   }
-  & :is(.block-more, .shot-grip) {
+  & :is(.block-more, .shot-grip, .shot-images) {
     display: inline-flex;
     align-items: center;
     justify-content: center;
@@ -208,7 +208,7 @@
     cursor: grab;
     touch-action: none;
   }
-  /* 只读或断线时，会改内容的控件不能点。 */
+  /* 只读或断线时，会改内容的控件不能点；看图和菜单仍然可以用。 */
   &[contenteditable='false'] :is(.seconds-input, .shot-size, .shot-grip, .shot-add) {
     pointer-events: none;
   }
@@ -265,6 +265,18 @@
     & .block-more {
       margin-left: auto;
     }
+    & .is-blank:is(.shot-images) {
+      opacity: 0;
+    }
+  }
+  & .shot:is(:hover, .is-active, :focus-within) .shot-images {
+    opacity: 1;
+  }
+  & .shot-images img {
+    display: none;
+  }
+  & .shot-images:not(.is-blank)::before {
+    content: '图';
   }
   & .shot-cells {
     display: none;
@@ -359,6 +371,18 @@
       height: 15px;
       margin-top: 6px;
       accent-color: var(--primary);
+    }
+  }
+  & .shot-images {
+    grid-column: image;
+    grid-row: 1 / -1;
+    align-self: start;
+    margin: 0.35rem auto 0;
+    & img {
+      width: 48px;
+      height: 32px;
+      object-fit: cover;
+      border-radius: 4px;
     }
   }
   & .shot-size {
```

- [ ] **Step 8: 接到页面上**

文件拖歪了、没落在能放的地方时，不让浏览器离开页面去打开它。

修改 `apps/web/src/script/tools.tsx`：

```diff
--- a/apps/web/src/script/tools.tsx
+++ b/apps/web/src/script/tools.tsx
@@ -109,11 +109,12 @@
   outline: Outline
   id: string
   anchor: HTMLElement
+  onImages: () => void
   onClose: () => void
 }
 
 /** 镜和格右边「…」的菜单。 */
-export function BlockMenu({ opened, outline, id, anchor, onClose }: BlockMenuProps) {
+export function BlockMenu({ opened, outline, id, anchor, onImages, onClose }: BlockMenuProps) {
   const canEdit = useStore(opened.session.store, isEditable)
   const { actions } = opened.editor
   const segment = outline.segments.find((item) => item.id === id)
@@ -128,6 +129,7 @@
           <SubMenu label="移到另一格">{segmentItems(outline, (target) => actions.moveToSegment([id], target))}</SubMenu>
           <MenuSeparator />
           <MenuItem onSelect={() => actions.addShotAfter(id)}>在下面插入一镜</MenuItem>
+          <MenuItem onSelect={onImages}>参考图</MenuItem>
           <MenuItem onSelect={() => actions.duplicate(actions.indexesOf([id]))}>复制</MenuItem>
           <MenuSeparator />
           <MenuItem danger onSelect={() => removeBlocks(opened, actions.indexesOf([id]), '一镜')}>
```

修改 `apps/web/src/script/page.tsx`：

```diff
--- a/apps/web/src/script/page.tsx
+++ b/apps/web/src/script/page.tsx
@@ -1,3 +1,4 @@
+import { RequestError } from '@juben/contract'
 import { FIELD_KINDS, formatTotal, KIND_LABELS } from '@juben/script'
 import type { FieldKind, Outline } from '@juben/script'
 import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
@@ -6,14 +7,19 @@
 import { useStore } from 'zustand'
 import { Notice } from '@/components/notice.tsx'
 import { Button } from '@/components/ui/button.tsx'
-import { queryClient } from '@/lib/api.ts'
+import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
+import { messageOf, queryClient } from '@/lib/api.ts'
 import { cn } from '@/lib/cn.ts'
 import { useSignedIn } from '@/lib/me.ts'
 import { usePreferences } from '@/lib/preferences.ts'
 import { Board, topCard } from './board.tsx'
 import { columnsOf, visibleKinds } from './editor/columns.ts'
+import { insertImported } from './editor/commands.ts'
 import { ScriptEditor } from './editor/editor.ts'
 import type { Opened } from './editor/editor.ts'
+import { pastePlain } from './editor/paste.ts'
+import { ImagesDialog } from './images-dialog.tsx'
+import { uploadImage } from './images.ts'
 import { isEditable, ScriptSession } from './session.ts'
 import { BatchBar, BlockMenu, ColumnMenu, EditTools, SegmentTabs } from './tools.tsx'
 import { TopBar, VIEWS } from './top-bar.tsx'
@@ -29,17 +35,22 @@
   const [outline, setOutline] = useState(EMPTY)
   const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
   const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
+  const [imagesOf, setImagesOf] = useState<string | null>(null)
+  const [pasted, setPasted] = useState<string | null>(null)
 
   useEffect(() => {
     // 断线可能是因为这台电脑被退出了，顺便核对一次身份。
     const session = new ScriptSession(scriptId, { id, name, color }, () =>
       queryClient.invalidateQueries({ queryKey: ['me'] }),
     )
-    const editor = new ScriptEditor(mount.current!, scroller.current!, session, {
+    const editor: ScriptEditor = new ScriptEditor(mount.current!, scroller.current!, session, {
       onOutline: setOutline,
       onPicked: setPicked,
       onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
       openMenu: (blockId, anchor) => setMenu({ id: blockId, anchor }),
+      openImages: setImagesOf,
+      askShots: setPasted,
+      addImages: (shotId, files) => addImages(editor, shotId, files),
     })
     setOpened({ session, editor })
     return () => {
@@ -68,6 +79,8 @@
     if (opened && anchor && view !== 'board') opened.editor.reveal(anchor)
   }, [opened, view, anchor])
 
+  const shot = outline.segments.flatMap(({ shots }) => shots).find((item) => item.id === imagesOf)
+
   return (
     <div className="relative flex h-full flex-col">
       {opened ? (
@@ -87,11 +100,36 @@
         {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
       </footer>
       {opened && menu && (
-        <BlockMenu opened={opened} outline={outline} id={menu.id} anchor={menu.anchor} onClose={() => setMenu(null)} />
-      )}
+        <BlockMenu
+          opened={opened}
+          outline={outline}
+          id={menu.id}
+          anchor={menu.anchor}
+          onImages={() => setImagesOf(menu.id)}
+          onClose={() => setMenu(null)}
+        />
+      )}
+      {opened && shot && (
+        <ImagesDialog
+          opened={opened}
+          shot={shot}
+          onAdd={(files) => addImages(opened.editor, shot.id, files)}
+          onClose={() => setImagesOf(null)}
+        />
+      )}
+      {opened && pasted !== null && <PasteDialog opened={opened} text={pasted} onClose={() => setPasted(null)} />}
       {opened && <Unavailable opened={opened} />}
     </div>
   )
+}
+
+function addImages(editor: ScriptEditor, shotId: string, files: File[]): void {
+  if (files.length === 0) return
+  const work = Promise.all(files.map(uploadImage)).then((ids) => {
+    if (!editor.editor.isEditable) throw new RequestError('offline', '现在不能编辑，参考图没有放进去，请稍后再试')
+    editor.actions.addImages(shotId, ids)
+  })
+  toast.promise(work, { loading: `正在上传 ${files.length} 张参考图…`, success: '参考图放好了', error: messageOf })
 }
 
 /** 剧本被删除或读不出来时，盖住整个页面。 */
@@ -169,6 +207,7 @@
 
 const HEADS = [
   ['no', '镜'],
+  ['image', '参考图'],
   ['size', '景别'],
   ['seconds', '时长'],
 ] as const
@@ -184,10 +223,38 @@
       style={{ gridTemplateColumns: columnsOf(kinds) }}
     >
       {heads.map(([column, label]) => (
-        <span key={column} style={{ gridColumn: column }} className={column === 'no' ? 'text-center' : 'px-2.5'}>
+        <span
+          key={column}
+          style={{ gridColumn: column }}
+          className={column === 'no' || column === 'image' ? 'text-center' : 'px-2.5'}
+        >
           {label}
         </span>
       ))}
     </div>
   )
 }
+
+function PasteDialog({ opened, text, onClose }: { opened: Opened; text: string; onClose: () => void }) {
+  const { view } = opened.editor.editor
+  const paste = (work: () => void) => () => {
+    onClose()
+    if (view.editable) work()
+    view.focus()
+  }
+  return (
+    <Dialog open onClose={onClose} title="粘贴的文字里有镜头标记" description="按镜头导入会认出格、镜、时长和景别。">
+      <DialogActions>
+        <Button onClick={paste(() => pastePlain(view, text))}>按普通文字粘贴</Button>
+        <Button
+          variant="primary"
+          onClick={paste(() =>
+            view.dispatch(insertImported(view.state, text, opened.session.store.getState().defaultTarget)),
+          )}
+        >
+          按镜头导入
+        </Button>
+      </DialogActions>
+    </Dialog>
+  )
+}
```

修改 `apps/web/src/main.tsx`：

```diff
--- a/apps/web/src/main.tsx
+++ b/apps/web/src/main.tsx
@@ -2,6 +2,14 @@
 import { createRoot } from 'react-dom/client'
 import { App } from './app.tsx'
 import './styles/index.css'
+
+// 文件拖歪了、没落在能放的地方时，不让浏览器离开页面去打开它。选文件的输入框除外。
+for (const name of ['dragover', 'drop'] as const) {
+  window.addEventListener(name, (event) => {
+    const hasFiles = event.dataTransfer?.types.includes('Files')
+    if (hasFiles && !(event.target instanceof HTMLInputElement)) event.preventDefault()
+  })
+}
 
 createRoot(document.getElementById('root')!).render(
   <StrictMode>
```

- [ ] **Step 9: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test images.spec paste.spec
```

预期：通过，显示 `4 passed`。

- [ ] **Step 10: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 参考图和粘贴"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
