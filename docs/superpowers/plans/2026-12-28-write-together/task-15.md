# Task 15: 整镜、整格的操作

> 第 15 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 15 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 镜和格右边的「…」菜单能上移、下移、复制、删除、移到别的格、取消格；`Alt + ↑/↓` 移动当前镜；删除后能点「撤销」。别人正在写的动不了，会提示是谁。

**怎么验证：** `pnpm e2e`，新增 3 条。

**Files:**

- Create: `apps/web/src/script/editor/actions.ts` — 整镜、整格的移动、复制、删除
- Modify: `apps/web/src/script/editor/commands.ts:199,213`
- Modify: `apps/web/src/script/editor/dom.ts:12`
- Modify: `apps/web/src/script/editor/views.ts:4,93,95,110,142,144,148`
- Modify: `apps/web/src/script/editor/guards.ts:8,31`
- Modify: `apps/web/src/script/editor/editor.ts:9-96`
- Modify: `apps/web/src/styles/editor.css:177,180,224`
- Modify: `apps/web/src/components/ui/menu.tsx:10,14,17-18,47`
- Modify: `apps/web/src/script/tools.tsx:7,60`
- Modify: `apps/web/src/script/page.tsx:13,23,32,52`
- Test: `apps/web/e2e/blocks.spec.ts` — 移动、复制、删除、取消格

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/routes.ts
type Person = { id: string; name: string; color: string }

// packages/script/src/blocks.ts
function copyBlocks(content: Y.XmlFragment, indexes: readonly number[], to: number): Y.XmlElement[]
function removeBlocks(content: Y.XmlFragment, indexes: readonly number[]): void

// packages/script/src/ydoc.ts
const contentOf: (ydoc: Y.Doc) => Y.XmlFragment

// apps/web/e2e/editor.ts
function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void>
const cell: (page: Page, no: number, kind = 'visual') => Locator
const editorOf: (page: Page) => Locator
function openScript(page: Page, id: string): Promise<void>
function openTogether(host: Host, markdown: string): Promise<[Page, Page]>
const same: (a: Page, b: Page) => Promise<void>
const shotAt: (page: Page, no: number) => Locator
const textOf: (target: Locator) => Promise<string>
const visuals: (page: Page) => Promise<string[]>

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

// apps/web/src/components/ui/menu.tsx
function Menu({ trigger, anchor, onClose, children }: MenuProps): JSX.Element
const MenuItem: ({
  className,
  danger,
  ...props
}: ComponentProps<typeof Primitive.Item> & { danger?: boolean }) => JSX.Element
const SubMenu: ({ label, children }: { label: string; children: ReactNode }) => JSX.Element
interface MenuProps {
  /** 点它打开菜单。 */
  trigger?: ReactNode
  /** 没有 trigger 时，菜单直接打开并贴着这个元素，用在编辑器里的按钮上。 */
  anchor?: HTMLElement | undefined
  onClose?: () => void
  children: ReactNode
}

// apps/web/src/script/editor/blocks.ts
const blocksOf: (state: EditorState) => BlocksState
function posOf(doc: PMNode, id: string): number | null
interface BlocksState {
  outline: Outline
  defaultTarget: number
  /** 别人正在写的内容块：编号对应到人。 */
  writers: ReadonlyMap<string, Person>
  /** 光标所在的镜。 */
  activeId: string | null
  decorations: DecorationSet
}

// apps/web/src/script/editor/commands.ts
function createShot(schema: Schema, attrs: Record<string, unknown> = {}, fields: PMNode[] = []): PMNode

// apps/web/src/script/session.ts
class ScriptSession {
  readonly me: Person
  readonly doc: Y.Doc
  readonly undo: ScriptUndoManager
  readonly provider: PausableProvider
  readonly store: StoreApi<SessionState>
  constructor(scriptId: string, me: Person, onDisconnect: () => void)
  setPresence<K extends keyof Presence>(key: K, value: Presence[K]): void
  destroy(): void
}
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

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/web/src/script/editor/actions.ts
class Actions {
  constructor(view: EditorView, session: ScriptSession, onBlocked: (names: string[]) => void)
  indexesOf(ids: Iterable<string>): number[]
  segmentIndexes(id: string): number[]
  moveTo(indexes: number[], to: number): void
  shift(id: string, direction: 1 | -1): void
  shiftSegment(id: string, direction: 1 | -1): void
  moveToSegment(ids: Iterable<string>, segmentId: string): void
  duplicate(indexes: number[]): void
  remove(indexes: number[]): boolean
  addShotAfter(id: string): void
  ungroup(id: string): void
}

// apps/web/src/script/editor/editor.ts
class ScriptEditor {
  /* 只列这个任务新增或改过的 */
  readonly actions: Actions
}
```

---

- [ ] **Step 1: 写测试**

新建 `apps/web/e2e/blocks.spec.ts`：

```ts
import { caret, cell, editorOf, openScript, openTogether, same, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('格：设为格、新建、改目标时长、整格下移、取消、删除后撤销', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(`开场\n\n${small('甲乙', '丙')}`))
  const titles = page.locator('.segment-title')
  const menu = async (index: number, item: string) => {
    await page.locator('.segment').nth(index).getByTitle('更多操作').click()
    await page.getByRole('menuitem', { name: item }).click()
  }
  await caret(editorOf(page).locator('p', { hasText: '开场' }))
  await page.getByRole('button', { name: '设为格' }).click()
  await expect(titles).toHaveText(['开场', 'A · 第1格', 'B · 第2格'])

  const target = page.locator('.segment').nth(1).getByLabel('这一格的目标时长，秒')
  await target.fill('6')
  await target.press('Enter')
  await expect(page.locator('.segment').nth(1)).toHaveAttribute('data-status', 'ok')
  await expect(page.locator('.segment').nth(2)).toHaveAttribute('data-status', 'mismatch')

  await menu(1, '整格下移')
  await expect(titles).toHaveText(['开场', 'B · 第2格', 'A · 第1格'])
  expect(await visuals(page)).toEqual(['丙', '甲', '乙'])
  await menu(2, '取消这一格')
  await expect(editorOf(page).locator('h2')).toHaveText('A · 第1格')
  await expect(shotAt(page, 2)).toHaveAttribute('data-no', '2')

  await menu(1, '删除整格和里面的镜')
  await expect(page.locator('.shot')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).last().click()
  await expect(page.locator('.shot')).toHaveCount(3)

  // 新的一格放在光标所在那一格的后面。
  await caret(cell(page, 3))
  await page.getByRole('button', { name: '新建一格' }).click()
  await page.keyboard.type('C · 结尾')
  await expect(titles.last()).toHaveText('C · 结尾')
  await expect(page.locator('.shot')).toHaveCount(4)
})

test('移动时别人在另一镜打字，字还在原来那一镜；撤销后别人改的字也还在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙丁'))
  await caret(cell(b, 3))
  const typing = b.keyboard.type('继续写'.repeat(10), { delay: 20 })
  await caret(cell(a, 2))
  await a.keyboard.press('Alt+ArrowDown')
  await typing
  await expect.poll(() => visuals(a)).toEqual(['甲', `丙${'继续写'.repeat(10)}`, '乙', '丁'])

  // 别人在移动后的那一镜里又写了几个字，再撤销移动。
  await caret(cell(b, 3))
  await b.keyboard.type('加几个字')
  await expect.poll(() => textOf(cell(a, 3))).toBe('乙加几个字')
  await a.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(() => visuals(a)).toEqual(['甲', '乙加几个字', `丙${'继续写'.repeat(10)}`, '丁'])
  await same(a, b)
})

test('别人正在写的镜：能改字，不能移、删、切，提示是谁', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'))
  await caret(cell(b, 2))
  await b.keyboard.type('正在写')
  await expect(shotAt(a, 2)).toHaveAttribute('data-writer', '小林正在写')
  const blocked = a.getByText('小林正在写，先别动这里')
  const before = await visuals(a)

  for (const item of ['上移', '删除']) {
    await shotAt(a, 2).getByTitle('更多操作').click()
    await a.getByRole('menuitem', { name: item }).click()
    await expect(blocked).toBeVisible()
    expect(await visuals(a)).toEqual(before)
  }
  // 从中间切成两镜，会把对方正在写的后半段挪走。
  await caret(cell(a, 2), 'start')
  await a.keyboard.press('ArrowRight')
  await a.getByRole('button', { name: '切成镜头' }).click()
  expect(await visuals(a)).toEqual(before)
  // 选中一大片再按删除，也一样拦住。
  await caret(cell(a, 1), 'start')
  await a.keyboard.press('ControlOrMeta+a')
  await a.keyboard.press('Backspace')
  expect(await visuals(a)).toEqual(before)

  await caret(cell(a, 2), 'start')
  await a.keyboard.type('可以改字')
  await expect.poll(() => textOf(cell(b, 2))).toBe('可以改字乙正在写')
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test blocks.spec -x
```

预期：失败，`1 failed`。要等几秒到半分钟。加了 `-x`，第一条不通过就停。

- [ ] **Step 3: 写整镜、整格的操作**

都直接改协作数据，用第 4 个任务写好的函数。断线或只读时什么都不做，因为菜单可能是断线前打开的。移动后光标还留在原来那个字旁边。

新建 `apps/web/src/script/editor/actions.ts`：

```ts
import type { Person } from '@juben/contract'
import { contentOf, copyBlocks, removeBlocks } from '@juben/script'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { ScriptSession } from '../session.ts'
import { blocksOf, posOf } from './blocks.ts'
import { createShot, segmentToHeading } from './commands.ts'

/**
 * 对整镜、整格的操作。移动、复制、删除都直接改协作数据（原因见 packages/script 的 blocks.ts），
 * 编辑器随后按新的数据刷新。断线或只读时什么都不做：菜单可能是断线前打开的。
 */
export class Actions {
  private readonly view: EditorView
  private readonly session: ScriptSession
  private readonly onBlocked: (names: string[]) => void

  constructor(view: EditorView, session: ScriptSession, onBlocked: (names: string[]) => void) {
    this.view = view
    this.session = session
    this.onBlocked = onBlocked
  }

  private get content() {
    return contentOf(this.session.doc)
  }

  /** 这些编号在整份剧本里排第几。 */
  indexesOf(ids: Iterable<string>): number[] {
    const wanted = new Set(ids)
    const found: number[] = []
    this.view.state.doc.forEach((node, _pos, index) => {
      if (wanted.has(String(node.attrs.id))) found.push(index)
    })
    return found
  }

  /** 一格包含标题和到下一格之前的所有内容。 */
  segmentIndexes(id: string): number[] {
    const { doc } = this.view.state
    const [first] = this.indexesOf([id])
    if (first === undefined) return []
    let end = first + 1
    while (end < doc.childCount && doc.child(end).type.name !== 'segment') end += 1
    return Array.from({ length: end - first }, (_, i) => first + i)
  }

  /** 里面有别人正在写的内容时不能移动和删除，提示是谁。 */
  private isFree(indexes: number[]): boolean {
    if (indexes.length === 0 || !this.view.editable) return false
    const { writers } = blocksOf(this.view.state)
    const busy = new Set<Person>()
    for (const index of indexes) {
      const block = this.view.state.doc.child(index)
      const check = (id: unknown) => {
        const writer = writers.get(String(id))
        if (writer) busy.add(writer)
      }
      check(block.attrs.id)
      block.descendants((node) => check(node.attrs.id))
    }
    if (busy.size > 0) this.onBlocked([...busy].map(({ name }) => name))
    return busy.size === 0
  }

  /** 移动后光标还留在原来那个字旁边。 */
  private keepCursor(run: () => void): void {
    const { $anchor, $head } = this.view.state.selection
    const id = $head.depth > 0 ? ($head.node(1).attrs.id as string | null) : null
    const offsets =
      id && $anchor.sameParent($head) ? [$anchor.pos - $head.before(1), $head.pos - $head.before(1)] : null
    run()
    if (!offsets) return
    const { doc, tr } = this.view.state
    doc.forEach((node, pos) => {
      if (node.attrs.id !== id) return
      const [anchor, head] = offsets.map((offset) => Math.min(pos + offset, pos + node.nodeSize - 1))
      this.view.dispatch(tr.setSelection(TextSelection.between(doc.resolve(anchor!), doc.resolve(head!))))
    })
  }

  /** 放到第 to 个内容块之前。 */
  moveTo(indexes: number[], to: number): void {
    if (this.isFree(indexes)) this.keepCursor(() => this.session.undo.move(indexes, to))
  }

  /** 上移或下移一个位置。越过格标题就到了别的格。 */
  shift(id: string, direction: 1 | -1): void {
    const [index] = this.indexesOf([id])
    if (index !== undefined) this.moveTo([index], direction === 1 ? index + 2 : index - 1)
  }

  shiftSegment(id: string, direction: 1 | -1): void {
    const indexes = this.segmentIndexes(id)
    const { doc } = this.view.state
    const starts: number[] = []
    doc.forEach((node, _pos, index) => {
      if (node.type.name === 'segment') starts.push(index)
    })
    const here = starts.indexOf(indexes[0]!)
    // 往下移：放到下一格的后面，也就是再下一格的前面。
    const to =
      direction === -1 ? starts[here - 1] : here + 1 < starts.length ? (starts[here + 2] ?? doc.childCount) : undefined
    if (to !== undefined) this.moveTo(indexes, to)
  }

  moveToSegment(ids: Iterable<string>, segmentId: string): void {
    this.moveTo(this.indexesOf(ids), this.segmentIndexes(segmentId).at(-1)! + 1)
  }

  private edit(work: () => void): void {
    if (this.view.editable) this.session.undo.edit(work)
  }

  duplicate(indexes: number[]): void {
    if (indexes.length > 0) this.edit(() => copyBlocks(this.content, indexes, indexes.at(-1)! + 1))
  }

  remove(indexes: number[]): boolean {
    if (!this.isFree(indexes)) return false
    this.edit(() => removeBlocks(this.content, indexes))
    return true
  }

  addShotAfter(id: string): void {
    const pos = posOf(this.view.state.doc, id)
    if (pos === null || !this.view.editable) return
    const { state } = this.view
    const at = pos + state.doc.nodeAt(pos)!.nodeSize
    const tr = state.tr.insert(at, createShot(state.schema))
    this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView())
    this.view.focus()
  }

  /** 取消这一格：标题变回普通标题，里面的镜并到上一格。 */
  ungroup(id: string): void {
    const pos = posOf(this.view.state.doc, id)
    if (pos !== null && this.view.editable) this.view.dispatch(segmentToHeading(this.view.state, pos))
  }
}
```

修改 `apps/web/src/script/editor/commands.ts`：

```diff
--- a/apps/web/src/script/editor/commands.ts
+++ b/apps/web/src/script/editor/commands.ts
@@ -197,7 +197,7 @@
   return insertShot(tr, tr.mapping.map(after), createShot(state.schema, {}, tail))
 }
 
-/** 标题或普通段落设为格。 */
+/** 标题设为格，格变回标题。 */
 export const headingToSegment: Command = (state, dispatch) => {
   const { $from } = state.selection
   const node = $from.depth === 1 ? $from.parent : null
@@ -211,6 +211,12 @@
   )
   dispatch?.(tr.setSelection(TextSelection.create(tr.doc, $from.pos)))
   return true
+}
+
+export function segmentToHeading(state: EditorState, pos: number): Transaction {
+  const node = state.doc.nodeAt(pos)!
+  const heading = state.schema.nodes.heading!.create({ id: node.attrs.id as string | null, level: 2 }, node.content)
+  return state.tr.replaceWith(pos, pos + node.nodeSize, heading)
 }
 
 /** 新建一格，带一镜。放在光标所在那一格的末尾，没有格就放到最后。 */
```

- [ ] **Step 4: 加上「…」按钮和快捷键**

修改 `apps/web/src/script/editor/dom.ts`：

```diff
--- a/apps/web/src/script/editor/dom.ts
+++ b/apps/web/src/script/editor/dom.ts
@@ -10,3 +10,17 @@
   element.append(...children)
   return element
 }
+
+const MORE = 'M5 12h.01M12 12h.01M19 12h.01'
+const ICONS = { more: MORE }
+
+export function icon(name: keyof typeof ICONS): SVGSVGElement {
+  const ns = 'http://www.w3.org/2000/svg'
+  const svg = document.createElementNS(ns, 'svg')
+  svg.setAttribute('viewBox', '0 0 24 24')
+  svg.setAttribute('aria-hidden', 'true')
+  const path = document.createElementNS(ns, 'path')
+  path.setAttribute('d', ICONS[name])
+  svg.append(path)
+  return svg
+}
```

修改 `apps/web/src/script/editor/views.ts`：

```diff
--- a/apps/web/src/script/editor/views.ts
+++ b/apps/web/src/script/editor/views.ts
@@ -2,7 +2,12 @@
 import type { Node as PMNode } from '@tiptap/pm/model'
 import type { Decoration, EditorView, NodeView } from '@tiptap/pm/view'
 import { specOf } from './blocks.ts'
-import { h } from './dom.ts'
+import { h, icon } from './dom.ts'
+
+/** 镜和格上的按钮点了以后做什么，由页面提供。 */
+export interface BlockUi {
+  openMenu(id: string, anchor: HTMLElement): void
+}
 
 const WRITING = 'juben:writing'
 /** 在景别、时长这些控件里改了哪一镜。没有这个标记时，按光标位置算。 */
@@ -91,8 +96,10 @@
   private readonly size = h('select', { className: 'shot-size', ariaLabel: '景别' })
   private readonly seconds = this.secondsInput('seconds', '时长，秒')
 
-  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined) {
+  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined, ui: BlockUi) {
     super(node, view, getPos)
+    const more = h('button', { type: 'button', className: 'block-more', title: '更多操作' }, icon('more'))
+    more.addEventListener('click', () => ui.openMenu(this.id, more))
     this.size.addEventListener('focus', () => this.fillSizes())
     this.size.addEventListener('pointerdown', () => this.fillSizes())
     this.size.addEventListener('change', () => {
@@ -108,6 +115,7 @@
         { className: 'shot-head', contentEditable: 'false' },
         this.size,
         h('span', { className: 'shot-seconds' }, this.seconds),
+        more,
       ),
       this.contentDOM,
     )
@@ -140,13 +148,29 @@
   private readonly total = h('span', { className: 'segment-total' })
   private readonly missing = h('span', { className: 'segment-missing' })
 
-  constructor(node: PMNode, decorations: readonly Decoration[], view: EditorView, getPos: () => number | undefined) {
+  constructor(
+    node: PMNode,
+    decorations: readonly Decoration[],
+    view: EditorView,
+    getPos: () => number | undefined,
+    ui: BlockUi,
+  ) {
     super(node, view, getPos)
+    const more = h('button', { type: 'button', className: 'block-more', title: '更多操作' }, icon('more'))
+    more.addEventListener('click', () => ui.openMenu(this.id, more))
     this.dom = h(
       'div',
       { className: 'segment', data: { segment: '' } },
       this.contentDOM,
-      h('div', { className: 'segment-tools', contentEditable: 'false' }, this.missing, this.total, this.target, '秒'),
+      h(
+        'div',
+        { className: 'segment-tools', contentEditable: 'false' },
+        this.missing,
+        this.total,
+        this.target,
+        '秒',
+        more,
+      ),
     )
     this.render()
     this.update(node, decorations)
```

修改 `apps/web/src/script/editor/guards.ts`：

```diff
--- a/apps/web/src/script/editor/guards.ts
+++ b/apps/web/src/script/editor/guards.ts
@@ -6,7 +6,7 @@
 import { blocksOf } from './blocks.ts'
 import { SPLIT_META } from './commands.ts'
 
-/** 这次改动是从协作数据来的：别人写的，或者撤销这类直接改数据的操作。 */
+/** 这次改动是从协作数据来的：别人写的，或者移动、撤销这类直接改数据的操作。 */
 export const isFromCollab = (tr: Transaction): boolean =>
   Boolean((tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin)
 
@@ -29,7 +29,7 @@
 
 /**
  * 别人正在写的内容块不能删、不能分开，也不能换成别的类型：那样对方后面打的字会丢。改里面的文字不受限制。
- * 撤销不经过这里，由撤销管理器自己处理。
+ * 移动和撤销不经过这里，由 actions.ts 和撤销管理器各自处理。
  */
 export const writersPlugin = (onBlocked: (names: string[]) => void): Plugin =>
   new Plugin({
```

修改 `apps/web/src/script/editor/editor.ts`：

```diff
--- a/apps/web/src/script/editor/editor.ts
+++ b/apps/web/src/script/editor/editor.ts
@@ -7,14 +7,16 @@
 import type { Command } from '@tiptap/pm/state'
 import { isEditable } from '../session.ts'
 import type { ScriptSession } from '../session.ts'
+import { Actions } from './actions.ts'
 import { blockIdAt, blocksOf, blocksPlugin, changeBlocks, posOf } from './blocks.ts'
 import * as commands from './commands.ts'
 import { idsPlugin, isFromCollab, writersPlugin } from './guards.ts'
 import { kindLabelRule, shotMarkerRule } from './input-rules.ts'
 import { SegmentView, ShotView, writingTarget } from './views.ts'
+import type { BlockUi } from './views.ts'
 import { WritingMarks } from './writing.ts'
 
-export interface EditorUi {
+export interface EditorUi extends BlockUi {
   /** 别人正在写，操作被拦下。 */
   onBlocked(names: string[]): void
   onOutline(outline: Outline): void
@@ -23,6 +25,7 @@
 /** 剧本编辑器。 */
 export class ScriptEditor {
   readonly editor: Editor
+  readonly actions: Actions
   private readonly session: ScriptSession
   private readonly ui: EditorUi
   private readonly writing: WritingMarks
@@ -51,13 +54,13 @@
             addNodeView:
               () =>
               ({ node, view, getPos }) =>
-                new ShotView(node, view, getPos),
+                new ShotView(node, view, getPos, ui),
           }),
           segment: Segment.extend({
             addNodeView:
               () =>
               ({ node, decorations, view, getPos }) =>
-                new SegmentView(node, decorations, view, getPos),
+                new SegmentView(node, decorations, view, getPos, ui),
           }),
         }),
         Collaboration.configure({
@@ -69,6 +72,7 @@
         this.behaviour(),
       ],
     })
+    this.actions = new Actions(this.editor.view, session, (names) => ui.onBlocked(names))
 
     this.editor.on('transaction', ({ transaction, editor }) => {
       if (transaction.docChanged && !isFromCollab(transaction)) {
@@ -85,6 +89,11 @@
 
   private behaviour(): Extension {
     const run = (command: Command) => () => command(this.editor.state, this.editor.view.dispatch, this.editor.view)
+    const shift = (direction: 1 | -1) => () => {
+      const shot = commands.shotAround(this.editor.state.selection.$head)
+      if (shot) this.actions.shift(String(shot.attrs.id), direction)
+      return shot !== null
+    }
     return Extension.create({
       name: 'juben',
       priority: 1000,
@@ -94,6 +103,8 @@
         'Mod-Enter': run(commands.nextShot),
         Backspace: run(commands.backspace('script')),
         Delete: run(commands.forwardDelete),
+        'Alt-ArrowUp': shift(-1),
+        'Alt-ArrowDown': shift(1),
       }),
       addInputRules: () => [shotMarkerRule(), kindLabelRule(() => 'script')],
       addProseMirrorPlugins: () => [blocksPlugin(), idsPlugin(), writersPlugin((names) => this.ui.onBlocked(names))],
```

修改 `apps/web/src/styles/editor.css`：

```diff
--- a/apps/web/src/styles/editor.css
+++ b/apps/web/src/styles/editor.css
@@ -175,9 +175,40 @@
     font-size: 12px;
     color: var(--muted-foreground);
   }
+  & svg {
+    width: 16px;
+    height: 16px;
+    fill: none;
+    stroke: currentColor;
+    stroke-width: 2;
+    stroke-linecap: round;
+    stroke-linejoin: round;
+  }
+  & .block-more {
+    display: inline-flex;
+    align-items: center;
+    justify-content: center;
+    gap: 0.25rem;
+    min-width: 28px;
+    height: 28px;
+    border-radius: 6px;
+    color: var(--muted-foreground);
+    font-size: 12px;
+    &:hover {
+      background: var(--secondary);
+      color: var(--foreground);
+    }
+  }
+  /* 这个图标是几个点，线要粗一些才看得清。 */
+  & .block-more svg {
+    stroke-width: 3;
+  }
   /* 只读或断线时，会改内容的控件不能点。 */
   &[contenteditable='false'] :is(.seconds-input, .shot-size) {
     pointer-events: none;
+  }
+  &[contenteditable='false'] .shot .block-more {
+    visibility: hidden;
   }
 }
 
@@ -223,6 +254,9 @@
     & .shot-size {
       width: 5.5rem;
     }
+    & .block-more {
+      margin-left: auto;
+    }
   }
   & .shot-body {
     grid-area: 2 / 2;
```

- [ ] **Step 5: 写菜单**

菜单要贴着编辑器里的按钮打开，所以给 `Menu` 加上 `anchor`。

修改 `apps/web/src/components/ui/menu.tsx`：

```diff
--- a/apps/web/src/components/ui/menu.tsx
+++ b/apps/web/src/components/ui/menu.tsx
@@ -8,14 +8,32 @@
 
 interface MenuProps {
   /** 点它打开菜单。 */
-  trigger: ReactNode
+  trigger?: ReactNode
+  /** 没有 trigger 时，菜单直接打开并贴着这个元素，用在编辑器里的按钮上。 */
+  anchor?: HTMLElement | undefined
+  onClose?: () => void
   children: ReactNode
 }
 
-export function Menu({ trigger, children }: MenuProps) {
+export function Menu({ trigger, anchor, onClose, children }: MenuProps) {
+  const box = anchor?.getBoundingClientRect()
   return (
-    <Primitive.Root modal={false}>
-      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
+    <Primitive.Root {...(anchor ? { open: true } : {})} onOpenChange={(open) => !open && onClose?.()} modal={false}>
+      <Primitive.Trigger asChild>
+        {trigger ?? (
+          <span
+            aria-hidden
+            style={{
+              position: 'fixed',
+              left: box?.left,
+              top: box?.top,
+              width: box?.width,
+              height: box?.height,
+              pointerEvents: 'none',
+            }}
+          />
+        )}
+      </Primitive.Trigger>
       <Primitive.Portal>
         <Primitive.Content align="end" sideOffset={4} collisionPadding={8} className={surface}>
           {children}
@@ -45,6 +63,8 @@
   <Primitive.Label className="px-2.5 py-1.5 text-xs text-muted-foreground">{children}</Primitive.Label>
 )
 
+export const MenuSeparator = () => <Primitive.Separator className="my-1 border-t" />
+
 export const SubMenu = ({ label, children }: { label: string; children: ReactNode }) => (
   <Primitive.Sub>
     <Primitive.SubTrigger className={cn(row, 'justify-between')}>
```

修改 `apps/web/src/script/tools.tsx`：

```diff
--- a/apps/web/src/script/tools.tsx
+++ b/apps/web/src/script/tools.tsx
@@ -5,6 +5,7 @@
 import { Button } from '@/components/ui/button.tsx'
 import type { ButtonProps } from '@/components/ui/button.tsx'
 import { Icon } from '@/components/ui/icon.tsx'
+import { Menu, MenuItem, MenuSeparator, SubMenu } from '@/components/ui/menu.tsx'
 import { headingToSegment, newSegment, toShots, whyNotToShots } from './editor/commands.ts'
 import type { Opened } from './editor/editor.ts'
 
@@ -58,3 +59,78 @@
     </div>
   )
 }
+
+/** 删除后给一个「撤销」。之后又改了别的，就不能直接撤这一步了。 */
+export function removeBlocks({ editor, session }: Opened, indexes: number[], what: string): void {
+  if (!editor.actions.remove(indexes)) return
+  const step = session.undo.undoStack.at(-1)
+  toast(`已删除${what}`, {
+    action: {
+      label: '撤销',
+      onClick: () => {
+        if (session.undo.undoStack.at(-1) === step) session.undo.undo()
+        else toast.info('之后又改了别的，请按 Ctrl/Cmd + Z 一步步撤销')
+      },
+    },
+  })
+}
+
+const segmentItems = (outline: Outline, onSelect: (segmentId: string) => void) =>
+  outline.segments.map(
+    ({ id, title }) =>
+      id && (
+        <MenuItem key={id} onSelect={() => onSelect(id)}>
+          {title || '没有标题的格'}
+        </MenuItem>
+      ),
+  )
+
+interface BlockMenuProps {
+  opened: Opened
+  outline: Outline
+  id: string
+  anchor: HTMLElement
+  onClose: () => void
+}
+
+/** 镜和格右边「…」的菜单。 */
+export function BlockMenu({ opened, outline, id, anchor, onClose }: BlockMenuProps) {
+  const { actions } = opened.editor
+  const isSegment = outline.segments.some((item) => item.id === id)
+  return (
+    <Menu anchor={anchor} onClose={onClose}>
+      {isSegment ? (
+        <SegmentItems opened={opened} id={id} />
+      ) : (
+        <>
+          <MenuItem onSelect={() => actions.shift(id, -1)}>上移</MenuItem>
+          <MenuItem onSelect={() => actions.shift(id, 1)}>下移</MenuItem>
+          <SubMenu label="移到另一格">{segmentItems(outline, (target) => actions.moveToSegment([id], target))}</SubMenu>
+          <MenuSeparator />
+          <MenuItem onSelect={() => actions.addShotAfter(id)}>在下面插入一镜</MenuItem>
+          <MenuItem onSelect={() => actions.duplicate(actions.indexesOf([id]))}>复制</MenuItem>
+          <MenuSeparator />
+          <MenuItem danger onSelect={() => removeBlocks(opened, actions.indexesOf([id]), '一镜')}>
+            删除
+          </MenuItem>
+        </>
+      )}
+    </Menu>
+  )
+}
+
+function SegmentItems({ opened, id }: { opened: Opened; id: string }) {
+  const { actions } = opened.editor
+  return (
+    <>
+      <MenuItem onSelect={() => actions.shiftSegment(id, -1)}>整格上移</MenuItem>
+      <MenuItem onSelect={() => actions.shiftSegment(id, 1)}>整格下移</MenuItem>
+      <MenuItem onSelect={() => actions.duplicate(actions.segmentIndexes(id))}>复制整格</MenuItem>
+      <MenuSeparator />
+      <MenuItem onSelect={() => actions.ungroup(id)}>取消这一格</MenuItem>
+      <MenuItem danger onSelect={() => removeBlocks(opened, actions.segmentIndexes(id), '一格')}>
+        删除整格和里面的镜
+      </MenuItem>
+    </>
+  )
+}
```

修改 `apps/web/src/script/page.tsx`：

```diff
--- a/apps/web/src/script/page.tsx
+++ b/apps/web/src/script/page.tsx
@@ -11,7 +11,7 @@
 import { ScriptEditor } from './editor/editor.ts'
 import type { Opened } from './editor/editor.ts'
 import { isEditable, ScriptSession } from './session.ts'
-import { EditTools, SegmentTabs } from './tools.tsx'
+import { BlockMenu, EditTools, SegmentTabs } from './tools.tsx'
 import { TopBar } from './top-bar.tsx'
 
 const EMPTY: Outline = { segments: [], segmentCount: 0, shotCount: 0, totalTenths: 0 }
@@ -21,6 +21,7 @@
   const mount = useRef<HTMLDivElement>(null)
   const [opened, setOpened] = useState<Opened | null>(null)
   const [outline, setOutline] = useState(EMPTY)
+  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
 
   useEffect(() => {
     // 断线可能是因为这台电脑被退出了，顺便核对一次身份。
@@ -30,6 +31,7 @@
     const editor = new ScriptEditor(mount.current!, session, {
       onOutline: setOutline,
       onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
+      openMenu: (blockId, anchor) => setMenu({ id: blockId, anchor }),
     })
     setOpened({ session, editor })
     return () => {
@@ -50,6 +52,9 @@
       <footer className="flex h-8 shrink-0 items-center border-t bg-panel px-4 text-[13px] text-muted-foreground tabular-nums">
         {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
       </footer>
+      {opened && menu && (
+        <BlockMenu opened={opened} outline={outline} id={menu.id} anchor={menu.anchor} onClose={() => setMenu(null)} />
+      )}
       {opened && <Unavailable opened={opened} />}
     </div>
   )
```

- [ ] **Step 6: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test blocks.spec
```

预期：通过，显示 `3 passed`。

- [ ] **Step 7: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 整镜、整格的移动、复制和删除"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
