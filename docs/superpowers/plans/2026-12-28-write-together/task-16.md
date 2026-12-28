# Task 16: 分镜表

> 第 16 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 16 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 同一份内容换成表格：`Tab` 换单元格，长文字先收起，拖动把手换顺序，勾选几镜一起改景别、移动、复制、删除，列可以自己开关。

**怎么验证：** `pnpm e2e`，新增 7 条。

**Files:**

- Create: `apps/web/src/script/editor/columns.ts` — 分镜表有哪几列、多宽
- Create: `apps/web/src/script/editor/drag.ts` — 拖动把手换位置
- Modify: `apps/web/e2e/editor.ts:7-8,12,15,59`
- Modify: `apps/web/src/lib/preferences.ts:1,5,8`
- Modify: `apps/web/src/script/editor/blocks.ts:1-111`
- Modify: `apps/web/src/script/editor/dom.ts:13,14`
- Modify: `apps/web/src/script/editor/actions.ts:1,9,124`
- Modify: `apps/web/src/script/editor/views.ts:1-192`
- Modify: `apps/web/src/script/editor/editor.ts:2-177`
- Modify: `apps/web/src/styles/editor.css:140-333`
- Modify: `apps/web/src/script/top-bar.tsx:4,19,27,29,68`
- Modify: `apps/web/src/script/tools.tsx:1,4,7,10,59,136`
- Modify: `apps/web/src/script/page.tsx:1-125`
- Test: `apps/web/e2e/table.spec.ts` — 分镜表：Tab、展开、拖动、批量

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/script/src/blocks.ts
function setOnBlocks(
  content: Y.XmlFragment,
  indexes: readonly number[],
  name: 'size' | 'seconds',
  value: string | number | null,
): void

// packages/script/src/kinds.ts
type FieldKind = (typeof FIELD_KINDS)[number]
const FIELD_KINDS: readonly ['visual', 'camera', 'sound', 'dialogue', 'note']
function toKind(value: unknown): FieldKind
type ShotSize = (typeof SHOT_SIZES)[number]
const KIND_LABELS: Record<FieldKind, string>
const SHOT_SIZES: readonly ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写']

// apps/web/e2e/editor.ts
function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void>
const cell: (page: Page, no: number, kind = 'visual') => Locator
function openScript(page: Page, id: string, view: View = 'script'): Promise<void>
function openTogether(host: Host, markdown: string, view: View = 'script'): Promise<[Page, Page]>
const same: (a: Page, b: Page) => Promise<void>
const shotAt: (page: Page, no: number) => Locator
const textOf: (target: Locator) => Promise<string>
const visuals: (page: Page) => Promise<string[]>
type View = 'script' | 'table'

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
const small: (...groups: string[]) => string

// apps/web/src/components/ui/menu.tsx
const MenuCheck: ({ children, ...props }: ComponentProps<typeof Primitive.CheckboxItem>) => JSX.Element

// apps/web/src/lib/preferences.ts
const usePreferences: UseBoundStore<StoreApi<Preferences>>
interface Preferences {
  theme: 'system' | 'light' | 'dark'
  /** 分镜表里手动开关过的列。 */
  columns: Partial<Record<FieldKind, boolean>>
}

// apps/web/src/script/editor/commands.ts
function focusKind(state: EditorState, shotPos: number, kind: FieldKind): Transaction
function moveCell(
  state: EditorState,
  kinds: readonly FieldKind[],
  direction: 1 | -1,
): { tr: Transaction } | CellTarget | null
function neighbourShot(doc: PMNode, index: number, direction: 1 | -1): number | null
type Layout = 'script' | 'table'
interface CellTarget {
  /** head 是景别和时长，不在编辑器正文里，由镜的界面处理。 */
  head?: { shotPos: number; control: 'size' | 'seconds' }
}

// apps/web/src/script/editor/dom.ts
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K]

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

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/web/e2e/editor.ts
function openScript(page: Page, id: string, view: View = 'script'): Promise<void>
function openTogether(host: Host, markdown: string, view: View = 'script'): Promise<[Page, Page]>
type View = 'script' | 'table'

// apps/web/src/script/editor/editor.ts
class ScriptEditor {
  /* 只列这个任务新增或改过的 */
  setLayout(layout: Layout, kinds: readonly FieldKind[]): void
}
```

---

- [ ] **Step 1: 写测试**

修改 `apps/web/e2e/editor.ts`：

```diff
--- a/apps/web/e2e/editor.ts
+++ b/apps/web/e2e/editor.ts
@@ -4,16 +4,18 @@
 
 export const editorOf = (page: Page): Locator => page.locator('.script-editor')
 
-export async function openScript(page: Page, id: string): Promise<void> {
-  await page.goto(`/scripts/${id}`)
+type View = 'script' | 'table'
+
+export async function openScript(page: Page, id: string, view: View = 'script'): Promise<void> {
+  await page.goto(`/scripts/${id}?view=${view}`)
   await page.locator('.script-editor[contenteditable=true]').waitFor({ state: 'attached' })
 }
 
 /** 建一份剧本，管理员和「小林」一起打开。 */
-export async function openTogether(host: Host, markdown: string): Promise<[Page, Page]> {
+export async function openTogether(host: Host, markdown: string, view: View = 'script'): Promise<[Page, Page]> {
   const id = await host.script(markdown)
   const people = [await host.owner(), await host.member('小林')]
-  await Promise.all(people.map(({ page }) => openScript(page, id)))
+  await Promise.all(people.map(({ page }) => openScript(page, id, view)))
   return [people[0]!.page, people[1]!.page]
 }
 
@@ -57,3 +59,17 @@
   // 编辑器要等浏览器通知选区变了。
   await target.page().waitForTimeout(50)
 }
+
+/** 拖动第 from 镜的把手，放到第 to 镜的上边沿。 */
+export async function dragShot(page: Page, from: number, to: number): Promise<void> {
+  const grip = (await shotAt(page, from).locator('.shot-grip').boundingBox())!
+  await page.mouse.move(grip.x + 5, grip.y + 5)
+  await page.mouse.down()
+  const target = (await shotAt(page, to).boundingBox())!
+  await page.mouse.move(target.x + 60, target.y - 20, { steps: 4 })
+  await page.mouse.move(target.x + 60, target.y + 2, { steps: 4 })
+  await page.locator('.drop-line').waitFor()
+  // 落点按屏幕刷新的节奏计算，等它算到最新的位置。
+  await page.waitForTimeout(50)
+  await page.mouse.up()
+}
```

新建 `apps/web/e2e/table.spec.ts`：

```ts
import type { Page } from '@playwright/test'
import { caret, cell, dragShot, openScript, openTogether, same, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { fixture, small } from './samples.ts'

/** 现在光标在第几镜的哪一项。 */
const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const active = document.activeElement!
    if (!active.matches('.script-editor'))
      return `${active.closest('.shot')!.getAttribute('data-no')} ${active.ariaLabel}`
    const field =
      getSelection()!.anchorNode!.parentElement!.closest<HTMLElement>('p') ??
      (getSelection()!.anchorNode as HTMLElement)
    return `${field.closest('.shot')!.getAttribute('data-no')} ${field.dataset.kind}`
  })

test('Tab 按列走，走完到下一镜；Shift + Tab 走回来', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  await caret(cell(page, 1))
  const path = ['1 visual', '1 camera', '1 sound', '1 note', '2 景别', '2 时长，秒', '2 visual', '2 camera']
  for (const step of path.slice(1)) {
    await page.keyboard.press('Tab')
    await expect.poll(() => focused(page)).toBe(step)
  }
  for (const step of path.toReversed().slice(1)) {
    await page.keyboard.press('Shift+Tab')
    await expect.poll(() => focused(page)).toBe(step)
  }
  // 在时长里直接打数字，离开后生效。
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('Tab')
  await page.keyboard.type('4.5')
  await page.keyboard.press('Tab')
  await expect(page.locator('.segment-total')).toHaveText('合计 7.5 /')
})

test('超过四行先收起，光标进去自动展开，也可以点「展开」', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(await fixture(3)), 'table')
  const height = async (no: number) => (await shotAt(page, no).boundingBox())!.height
  const closed = await height(3)
  await shotAt(page, 3).locator('.shot-expand').click()
  await expect.poll(() => height(3)).toBeGreaterThan(closed + 20)
  await shotAt(page, 3).locator('.shot-expand').click()
  await expect.poll(() => height(3)).toBe(closed)
  await cell(page, 3).click()
  await expect.poll(() => height(3)).toBeGreaterThan(closed + 20)
  await cell(page, 2).click()
  await expect.poll(() => height(3)).toBe(closed)
})

test('点空白单元格就能写；列可以开关，对白有内容才显示', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙')), 'table')
  await expect(shotAt(page, 1).locator('[data-cell=dialogue]')).toBeHidden()
  await page.getByRole('button', { name: '列', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: '对白' }).click()
  await page.keyboard.press('Escape')
  await shotAt(page, 1).locator('[data-cell=dialogue]').click()
  await page.keyboard.type('走吧')
  expect(await textOf(cell(page, 1, 'dialogue'))).toBe('走吧')
  await expect(page.locator('.shot')).toHaveCount(2)
})

test('拖到别的格，镜号重排；撤销放回原处', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙', '丁戊')), 'table')
  await dragShot(page, 1, 5)
  expect(await visuals(page)).toEqual(['乙', '丙', '丁', '甲', '戊'])
  const numbers = () => page.locator('.shot').evaluateAll((shots) => shots.map((shot) => shot.getAttribute('data-no')))
  expect(await numbers()).toEqual(['1', '2', '1', '2', '3'])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(() => visuals(page)).toEqual(['甲', '乙', '丙', '丁', '戊'])

  // 按 Esc 取消拖动。
  const grip = (await shotAt(page, 1).locator('.shot-grip').boundingBox())!
  await page.mouse.move(grip.x + 5, grip.y + 5)
  await page.mouse.down()
  await page.mouse.move(grip.x + 5, grip.y + 300, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await visuals(page)).toEqual(['甲', '乙', '丙', '丁', '戊'])
})

test('勾选几镜一起改景别、移动、复制、删除', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲乙丙', '丁戊')), 'table')
  const bar = page.getByRole('toolbar', { name: '批量操作' })
  const pick = (no: number, shift = false) =>
    shotAt(page, no)
      .getByLabel('勾选这一镜')
      .click(shift ? { modifiers: ['Shift'] } : {})
  await pick(1)
  await pick(3, true)
  await expect(bar).toContainText('已选 3 镜')
  await pick(2)
  await bar.getByRole('button', { name: '改景别' }).click()
  await page.getByRole('menuitem', { name: '特写', exact: true }).click()
  const sizes = () => page.getByLabel('景别').evaluateAll((all) => all.map((one) => (one as HTMLSelectElement).value))
  await expect.poll(sizes).toEqual(['特写', '', '特写', '', ''])

  await bar.getByRole('button', { name: '移到' }).click()
  await page.getByRole('menuitem', { name: 'B · 第2格' }).click()
  await expect.poll(() => visuals(page)).toEqual(['乙', '丁', '戊', '甲', '丙'])
  await expect(bar).toContainText('已选 2 镜')
  await bar.getByRole('button', { name: '复制' }).click()
  await expect.poll(() => visuals(page)).toEqual(['乙', '丁', '戊', '甲', '丙', '甲', '丙'])
  await bar.getByRole('button', { name: '删除' }).click()
  await expect.poll(() => visuals(page)).toEqual(['乙', '丁', '戊', '甲', '丙'])
  await expect(bar).toBeHidden()
})

test('拖动时别人在另一镜打字，字还在原来那一镜；撤销后别人改的字也还在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙丁'), 'table')
  await caret(cell(b, 3))
  const typing = b.keyboard.type('继续写'.repeat(10), { delay: 20 })
  await dragShot(a, 2, 4)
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

test('别人正在写的镜拖不动，提示是谁', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'), 'table')
  await caret(cell(b, 2))
  await b.keyboard.type('正在写')
  await expect(shotAt(a, 2)).toHaveAttribute('data-writer', '小林正在写')
  await dragShot(a, 2, 1)
  await expect(a.getByText('小林正在写，先别动这里')).toBeVisible()
  expect(await visuals(a)).toEqual(['甲', '乙正在写', '丙'])
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test table.spec -x
```

预期：失败，`1 failed`。要等几秒到半分钟。加了 `-x`，第一条不通过就停。

- [ ] **Step 3: 写列和本机设置**

对白列平时隐藏，剧本里有对白时自动显示。手动开关过的列只影响这台电脑。

新建 `apps/web/src/script/editor/columns.ts`：

```ts
import { FIELD_KINDS } from '@juben/script'
import type { FieldKind } from '@juben/script'

const WIDTHS: Record<FieldKind, string> = {
  visual: 'minmax(0, 4fr)',
  camera: 'minmax(0, 2fr)',
  sound: 'minmax(0, 2fr)',
  dialogue: 'minmax(0, 2fr)',
  note: 'minmax(0, 1.5fr)',
}

/** 分镜表的列宽。表头和每一行都用它，所以对得齐。 */
export const columnsOf = (kinds: readonly FieldKind[]): string =>
  [
    '[pick] 56px [no] 40px [size] 84px [seconds] 84px',
    ...kinds.map((kind) => `[${kind}] ${WIDTHS[kind]}`),
    '[more] 36px',
  ].join(' ')

/** 哪几列文字要显示。没有手动开关过时，对白列有内容才显示，其他列都显示。 */
export const visibleKinds = (choices: Partial<Record<FieldKind, boolean>>, hasDialogue: boolean): FieldKind[] =>
  FIELD_KINDS.filter((kind) => choices[kind] ?? (kind !== 'dialogue' || hasDialogue))
```

修改 `apps/web/src/lib/preferences.ts`：

```diff
--- a/apps/web/src/lib/preferences.ts
+++ b/apps/web/src/lib/preferences.ts
@@ -1,12 +1,17 @@
+import type { FieldKind } from '@juben/script'
 import { create } from 'zustand'
 import { persist } from 'zustand/middleware'
 
 interface Preferences {
   theme: 'system' | 'light' | 'dark'
+  /** 分镜表里手动开关过的列。 */
+  columns: Partial<Record<FieldKind, boolean>>
 }
 
 /** 只影响自己这台电脑的设置。 */
-export const usePreferences = create(persist<Preferences>(() => ({ theme: 'system' }), { name: 'juben:preferences' }))
+export const usePreferences = create(
+  persist<Preferences>(() => ({ theme: 'system', columns: {} }), { name: 'juben:preferences' }),
+)
 
 const applyTheme = ({ theme }: Preferences) => {
   document.documentElement.dataset.theme = theme
```

- [ ] **Step 4: 写拖动**

自己写，不用浏览器自带的拖放：那样会和编辑器的拖放冲突，也不能在边缘自动滚动。

新建 `apps/web/src/script/editor/drag.ts`：

```ts
import type { EditorView } from '@tiptap/pm/view'
import { h } from './dom.ts'

/** 滚动区边缘这么近时自动滚动。 */
const EDGE = 60

/** 拖动时每一个能放的位置：放到第 index 个内容块之前，线画在 y。 */
function dropPoints(view: EditorView): { index: number; y: number }[] {
  const boxes: DOMRect[] = []
  view.state.doc.forEach((_node, pos) => boxes.push((view.nodeDOM(pos) as HTMLElement).getBoundingClientRect()))
  return [...boxes.map((box, index) => ({ index, y: box.top })), { index: boxes.length, y: boxes.at(-1)!.bottom }]
}

/** 拖动内容块。松开时调用 drop(index)，表示放到第 index 个内容块之前；按 Esc 取消。 */
export function startDrag(
  view: EditorView,
  scroller: HTMLElement,
  event: PointerEvent,
  drop: (index: number) => void,
): void {
  if (event.button !== 0 || !view.editable) return
  event.preventDefault()
  const line = h('div', { className: 'drop-line' })
  let pointer = event.clientY
  let target: number | null = null
  let frame = 0

  const follow = () => {
    const area = scroller.getBoundingClientRect()
    const overTop = area.top + EDGE - pointer
    const overBottom = pointer - (area.bottom - EDGE)
    if (overTop > 0) scroller.scrollTop -= Math.min(20, overTop / 3)
    else if (overBottom > 0) scroller.scrollTop += Math.min(20, overBottom / 3)

    const points = dropPoints(view)
    const nearest = points.reduce(
      (best, point) => (Math.abs(point.y - pointer) < Math.abs(best.y - pointer) ? point : best),
      points[0]!,
    )
    target = nearest.index
    const box = view.dom.getBoundingClientRect()
    Object.assign(line.style, { top: `${nearest.y}px`, left: `${box.left}px`, width: `${box.width}px` })
    frame = requestAnimationFrame(follow)
  }
  const finish = (commit: boolean) => {
    cancelAnimationFrame(frame)
    line.remove()
    document.body.classList.remove('is-dragging')
    controller.abort()
    if (commit && target !== null) drop(target)
  }
  const controller = new AbortController()
  const { signal } = controller
  window.addEventListener('pointermove', (move) => (pointer = move.clientY), { signal })
  window.addEventListener('pointerup', () => finish(true), { signal })
  window.addEventListener('pointercancel', () => finish(false), { signal })
  window.addEventListener('keydown', (press) => press.key === 'Escape' && finish(false), { signal })
  document.body.append(line)
  document.body.classList.add('is-dragging')
  follow()
}
```

- [ ] **Step 5: 加上勾选、展开和叠列**

分镜表里同一类有好几段时，上下叠在同一列。

修改 `apps/web/src/script/editor/blocks.ts`：

```diff
--- a/apps/web/src/script/editor/blocks.ts
+++ b/apps/web/src/script/editor/blocks.ts
@@ -1,5 +1,5 @@
 import type { Person } from '@juben/contract'
-import { buildOutline, formatTotal, toTenths } from '@juben/script'
+import { buildOutline, formatTotal, toKind, toTenths } from '@juben/script'
 import type { Outline } from '@juben/script'
 import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
 import { Plugin, PluginKey } from '@tiptap/pm/state'
@@ -11,13 +11,16 @@
   defaultTarget: number
   /** 别人正在写的内容块：编号对应到人。 */
   writers: ReadonlyMap<string, Person>
-  /** 光标所在的镜。 */
+  /** 分镜表里勾选的镜。 */
+  picked: ReadonlySet<string>
+  /** 光标所在的镜，分镜表里它自动展开。 */
   activeId: string | null
   decorations: DecorationSet
 }
 
-/** 传给格的界面用的信息。 */
+/** 传给镜和格的界面用的信息。 */
 export interface BlockSpec {
+  picked?: boolean
   total?: string
   missing?: number
   target?: string
@@ -28,7 +31,7 @@
 const key = new PluginKey<BlocksState>('blocks')
 export const blocksOf = (state: EditorState): BlocksState => key.getState(state)!
 
-/** 改这里管的状态，例如谁在写。不动文档。 */
+/** 改这里管的状态，例如勾选。不动文档。 */
 export const changeBlocks = (
   tr: Transaction,
   change: Partial<Omit<BlocksState, 'outline' | 'decorations'>>,
@@ -53,7 +56,7 @@
 }
 
 /**
- * 算出镜号、合计、谁在写，作为属性挂在内容块的网页元素上，由样式表显示。
+ * 算出镜号、合计、谁在写、勾选，作为属性挂在内容块的网页元素上，由样式表显示。
  * 这些都不存进文档。
  */
 export function blocksPlugin(): Plugin<BlocksState> {
@@ -65,6 +68,7 @@
           outline: buildOutline(doc, 0),
           defaultTarget: 0,
           writers: new Map(),
+          picked: new Set(),
           activeId: null,
           decorations: DecorationSet.empty,
         }),
@@ -83,7 +87,7 @@
 }
 
 function withDecorations(doc: PMNode, state: BlocksState): BlocksState {
-  const { outline, writers, activeId } = state
+  const { outline, writers, picked, activeId } = state
   const found: Decoration[] = []
   const mark = (pos: number, node: PMNode, attrs: Record<string, string>, spec?: BlockSpec) =>
     found.push(Decoration.node(pos, pos + node.nodeSize, attrs, spec))
@@ -93,7 +97,10 @@
   doc.forEach((node, pos) => {
     const shot = shots.get(pos)
     if (shot) {
-      mark(pos, node, { 'data-no': String(shot.no), class: shot.id === activeId ? 'is-active' : '' })
+      const isPicked = picked.has(shot.id)
+      const classes = [shot.id === activeId ? 'is-active' : '', isPicked ? 'is-picked' : '']
+      mark(pos, node, { 'data-no': String(shot.no), class: classes.join(' ').trim() }, { picked: isPicked })
+      stackFields(node, pos, mark)
     } else if (node.type.name === 'segment') {
       const { totalTenths, missing, status } = segments.get(pos)!
       const total = formatTotal(totalTenths)
@@ -109,3 +116,27 @@
   }
   return { ...state, decorations: DecorationSet.create(doc, found) }
 }
+
+/** 分镜表里同一类有好几段时，上下叠在同一列。只有一段的由样式表处理。 */
+function stackFields(
+  shot: PMNode,
+  pos: number,
+  mark: (pos: number, node: PMNode, attrs: Record<string, string>) => void,
+) {
+  const counts = new Map<string, number>()
+  shot.forEach((child) => {
+    if (child.type.name === 'field')
+      counts.set(toKind(child.attrs.kind), (counts.get(toKind(child.attrs.kind)) ?? 0) + 1)
+  })
+  const rows = Math.max(0, ...counts.values())
+  if (rows < 2) return
+  mark(pos, shot, { style: `grid-template-rows: repeat(${rows - 1}, auto) 1fr` })
+  const seen = new Map<string, number>()
+  shot.forEach((child, offset) => {
+    if (child.type.name !== 'field') return
+    const kind = toKind(child.attrs.kind)
+    const row = (seen.get(kind) ?? 0) + 1
+    seen.set(kind, row)
+    mark(pos + 1 + offset, child, { style: `grid-row: ${row} / ${row === counts.get(kind) ? -1 : row + 1}` })
+  })
+}
```

修改 `apps/web/src/script/editor/dom.ts`：

```diff
--- a/apps/web/src/script/editor/dom.ts
+++ b/apps/web/src/script/editor/dom.ts
@@ -11,8 +11,10 @@
   return element
 }
 
+const GRIP = 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01'
 const MORE = 'M5 12h.01M12 12h.01M19 12h.01'
-const ICONS = { more: MORE }
+const PLUS = 'M12 5v14M5 12h14'
+const ICONS = { grip: GRIP, more: MORE, plus: PLUS }
 
 export function icon(name: keyof typeof ICONS): SVGSVGElement {
   const ns = 'http://www.w3.org/2000/svg'
```

修改 `apps/web/src/script/editor/actions.ts`：

```diff
--- a/apps/web/src/script/editor/actions.ts
+++ b/apps/web/src/script/editor/actions.ts
@@ -1,5 +1,6 @@
 import type { Person } from '@juben/contract'
-import { contentOf, copyBlocks, removeBlocks } from '@juben/script'
+import { contentOf, copyBlocks, removeBlocks, setOnBlocks } from '@juben/script'
+import type { ShotSize } from '@juben/script'
 import { TextSelection } from '@tiptap/pm/state'
 import type { EditorView } from '@tiptap/pm/view'
 import type { ScriptSession } from '../session.ts'
@@ -7,7 +8,7 @@
 import { createShot, segmentToHeading } from './commands.ts'
 
 /**
- * 对整镜、整格的操作。移动、复制、删除都直接改协作数据（原因见 packages/script 的 blocks.ts），
+ * 对整镜、整格的操作。移动、复制、删除、批量修改都直接改协作数据（原因见 packages/script 的 blocks.ts），
  * 编辑器随后按新的数据刷新。断线或只读时什么都不做：菜单可能是断线前打开的。
  */
 export class Actions {
@@ -122,6 +123,10 @@
     return true
   }
 
+  setSize(ids: Iterable<string>, size: ShotSize | null): void {
+    this.edit(() => setOnBlocks(this.content, this.indexesOf(ids), 'size', size))
+  }
+
   addShotAfter(id: string): void {
     const pos = posOf(this.view.state.doc, id)
     if (pos === null || !this.view.editable) return
```

- [ ] **Step 6: 加上把手、勾选框、「+」和单元格**

修改 `apps/web/src/script/editor/views.ts`：

```diff
--- a/apps/web/src/script/editor/views.ts
+++ b/apps/web/src/script/editor/views.ts
@@ -1,12 +1,19 @@
-import { formatSeconds, parseSeconds, readShot, SHOT_SIZES } from '@juben/script'
+import { FIELD_KINDS, formatSeconds, KIND_LABELS, parseSeconds, readShot, SHOT_SIZES } from '@juben/script'
+import type { FieldKind } from '@juben/script'
 import type { Node as PMNode } from '@tiptap/pm/model'
 import type { Decoration, EditorView, NodeView } from '@tiptap/pm/view'
 import { specOf } from './blocks.ts'
+import { focusKind, moveCell, neighbourShot } from './commands.ts'
 import { h, icon } from './dom.ts'
 
 /** 镜和格上的按钮点了以后做什么，由页面提供。 */
 export interface BlockUi {
   openMenu(id: string, anchor: HTMLElement): void
+  pick(id: string, picked: boolean, range: boolean): void
+  startDrag(id: string, event: PointerEvent): void
+  addShotAfter(id: string): void
+  /** 分镜表里现在显示哪几列文字。 */
+  visibleKinds(): readonly FieldKind[]
 }
 
 const WRITING = 'juben:writing'
@@ -93,11 +100,23 @@
 export class ShotView extends BlockView {
   readonly dom: HTMLElement
   readonly contentDOM = h('div', { className: 'shot-body' })
+  private readonly pickBox = h('input', { type: 'checkbox', ariaLabel: '勾选这一镜' })
   private readonly size = h('select', { className: 'shot-size', ariaLabel: '景别' })
   private readonly seconds = this.secondsInput('seconds', '时长，秒')
-
-  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined, ui: BlockUi) {
+  private readonly ui: BlockUi
+
+  constructor(
+    node: PMNode,
+    decorations: readonly Decoration[],
+    view: EditorView,
+    getPos: () => number | undefined,
+    ui: BlockUi,
+  ) {
     super(node, view, getPos)
+    this.ui = ui
+    const grip = h('button', { type: 'button', className: 'shot-grip', title: '拖动调整顺序' }, icon('grip'))
+    grip.addEventListener('pointerdown', (event) => ui.startDrag(this.id, event))
+    this.pickBox.addEventListener('click', (event) => ui.pick(this.id, this.pickBox.checked, event.shiftKey))
     const more = h('button', { type: 'button', className: 'block-more', title: '更多操作' }, icon('more'))
     more.addEventListener('click', () => ui.openMenu(this.id, more))
     this.size.addEventListener('focus', () => this.fillSizes())
@@ -106,6 +125,10 @@
       this.set('size', this.size.value || null)
       this.render()
     })
+    const add = h('button', { type: 'button', className: 'shot-add', title: '在下面插入一镜' }, icon('plus'))
+    add.addEventListener('click', () => ui.addShotAfter(this.id))
+    const expand = h('button', { type: 'button', className: 'shot-expand' })
+    expand.addEventListener('click', () => this.dom.classList.toggle('is-open'))
 
     this.dom = h(
       'section',
@@ -113,13 +136,37 @@
       h(
         'div',
         { className: 'shot-head', contentEditable: 'false' },
+        h('span', { className: 'shot-pick' }, grip, this.pickBox),
         this.size,
         h('span', { className: 'shot-seconds' }, this.seconds),
         more,
       ),
+      // 底格放在正文前面，这样正文盖在上面，点到文字时是编辑器在处理。
+      h(
+        'div',
+        { className: 'shot-cells', contentEditable: 'false' },
+        ...FIELD_KINDS.map((kind) => this.cell(kind)),
+        expand,
+        add,
+      ),
       this.contentDOM,
     )
+    this.dom.addEventListener('keydown', (event) => this.onHeadTab(event))
+    shotViews.set(this.dom, this)
     this.render()
+    this.update(node, decorations)
+  }
+
+  /** 分镜表里每一列的底格。点空白处时，光标放到这一类文字里，没有就现建。 */
+  private cell(kind: FieldKind): HTMLElement {
+    const cell = h('div', { className: 'shot-cell', data: { cell: kind }, title: KIND_LABELS[kind] })
+    cell.addEventListener('mousedown', (event) => {
+      event.preventDefault()
+      if (!this.view.editable) return
+      this.view.dispatch(focusKind(this.view.state, this.pos, kind))
+      this.view.focus()
+    })
+    return cell
   }
 
   protected render(): void {
@@ -139,7 +186,33 @@
     )
     this.size.value = size ?? ''
   }
-}
+
+  focusControl(control: 'size' | 'seconds'): void {
+    if (control === 'size') this.size.focus()
+    else this.seconds.select()
+  }
+
+  private onHeadTab(event: KeyboardEvent): void {
+    if (event.key !== 'Tab' || event.isComposing) return
+    if (event.target !== this.size && event.target !== this.seconds) return
+    event.preventDefault()
+    const { state } = this.view
+    if (event.target === this.size && !event.shiftKey) return this.seconds.select()
+    if (event.target === this.seconds && event.shiftKey) return this.size.focus()
+    const kinds = this.ui.visibleKinds()
+    const target = event.shiftKey ? neighbourShot(state.doc, state.doc.resolve(this.pos).index(), -1) : this.pos
+    if (target === null || kinds.length === 0) return
+    this.view.focus()
+    this.view.dispatch(focusKind(this.view.state, target, kinds.at(event.shiftKey ? -1 : 0)!))
+  }
+
+  override update(node: PMNode, decorations: readonly Decoration[]): boolean {
+    this.pickBox.checked = specOf(decorations).picked ?? false
+    return super.update(node)
+  }
+}
+
+const shotViews = new WeakMap<Node, ShotView>()
 
 export class SegmentView extends BlockView {
   readonly dom: HTMLElement
@@ -190,3 +263,15 @@
     this.contentDOM.classList.toggle('is-blank', this.node.content.size === 0)
   }
 }
+
+/** Tab 到了景别或时长：焦点离开正文，放到那一镜的控件上。 */
+export function tabToCell(view: EditorView, kinds: readonly FieldKind[], direction: 1 | -1): boolean {
+  const target = moveCell(view.state, kinds, direction)
+  if (!target) return false
+  if ('tr' in target) view.dispatch(target.tr)
+  else if (target.head) {
+    const dom = view.nodeDOM(target.head.shotPos)
+    if (dom) shotViews.get(dom)?.focusControl(target.head.control)
+  }
+  return true
+}
```

- [ ] **Step 7: 让编辑器能换排版**

剧本视图和分镜表是同一个编辑器，只换 `data-layout`，所以换视图不丢光标，也不用重新连接。鼠标按着时先不展开和收起，不然正在点的位置会变，误选一大段。

修改 `apps/web/src/script/editor/editor.ts`：

```diff
--- a/apps/web/src/script/editor/editor.ts
+++ b/apps/web/src/script/editor/editor.ts
@@ -1,6 +1,6 @@
 import type { Person } from '@juben/contract'
 import { CONTENT_FIELD, createExtensions, Segment, Shot } from '@juben/script'
-import type { Outline } from '@juben/script'
+import type { FieldKind, Outline } from '@juben/script'
 import { Editor, Extension } from '@tiptap/core'
 import { Collaboration } from '@tiptap/extension-collaboration'
 import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
@@ -10,57 +10,72 @@
 import { Actions } from './actions.ts'
 import { blockIdAt, blocksOf, blocksPlugin, changeBlocks, posOf } from './blocks.ts'
 import * as commands from './commands.ts'
+import type { Layout } from './commands.ts'
+import { columnsOf } from './columns.ts'
+import { startDrag } from './drag.ts'
 import { idsPlugin, isFromCollab, writersPlugin } from './guards.ts'
 import { kindLabelRule, shotMarkerRule } from './input-rules.ts'
-import { SegmentView, ShotView, writingTarget } from './views.ts'
+import { SegmentView, ShotView, tabToCell, writingTarget } from './views.ts'
 import type { BlockUi } from './views.ts'
 import { WritingMarks } from './writing.ts'
 
-export interface EditorUi extends BlockUi {
+export interface EditorUi extends Pick<BlockUi, 'openMenu'> {
   /** 别人正在写，操作被拦下。 */
   onBlocked(names: string[]): void
   onOutline(outline: Outline): void
+  onPicked(picked: ReadonlySet<string>): void
 }
 
-/** 剧本编辑器。 */
+/** 剧本编辑器。剧本视图和分镜表是同一个编辑器，只换排版。 */
 export class ScriptEditor {
   readonly editor: Editor
   readonly actions: Actions
   private readonly session: ScriptSession
+  private readonly scroller: HTMLElement
   private readonly ui: EditorUi
   private readonly writing: WritingMarks
   private readonly cleanups: (() => void)[] = []
+  private layout: Layout = 'script'
+  private kinds: readonly FieldKind[] = []
   private pointerDown = false
-
-  constructor(mount: HTMLElement, session: ScriptSession, ui: EditorUi) {
+  private lastPicked: string | null = null
+  private measuring = 0
+
+  constructor(mount: HTMLElement, scroller: HTMLElement, session: ScriptSession, ui: EditorUi) {
     this.session = session
+    this.scroller = scroller
     this.ui = ui
     this.writing = new WritingMarks((ids) => session.setPresence('writing', ids))
+    const blockUi: BlockUi = {
+      openMenu: (id, anchor) => ui.openMenu(id, anchor),
+      visibleKinds: () => this.kinds,
+      pick: (id, picked, range) => this.pick(id, picked, range),
+      startDrag: (id, event) => this.drag(id, event),
+      addShotAfter: (id) => this.actions.addShotAfter(id),
+    }
     this.editor = new Editor({
       element: mount,
       editable: false,
       injectCSS: false,
       editorProps: {
-        attributes: {
-          class: 'script-editor',
-          spellcheck: 'false',
-          'aria-label': '剧本正文',
-          'data-layout': 'script',
-        },
+        attributes: { class: 'script-editor', spellcheck: 'false', 'aria-label': '剧本正文' },
+        // 分镜表的表头盖在上面，打字时光标不能滚到它下面去。
+        scrollThreshold: { top: 48, bottom: 24, left: 0, right: 0 },
+        scrollMargin: { top: 72, bottom: 48, left: 0, right: 0 },
       },
       extensions: [
         ...createExtensions({
           shot: Shot.extend({
             addNodeView:
               () =>
-              ({ node, view, getPos }) =>
-                new ShotView(node, view, getPos, ui),
+              ({ node, decorations, view, getPos }) =>
+                new ShotView(node, decorations, view, getPos, blockUi),
           }),
           segment: Segment.extend({
             addNodeView:
               () =>
               ({ node, decorations, view, getPos }) =>
-                new SegmentView(node, decorations, view, getPos, ui),
+                new SegmentView(node, decorations, view, getPos, blockUi),
           }),
         }),
         Collaboration.configure({
@@ -79,21 +94,29 @@
         const id = writingTarget(transaction) ?? blockIdAt(editor.state.selection.$head)
         if (id) this.writing.mark(id)
       }
-      if (transaction.docChanged) ui.onOutline(blocksOf(editor.state).outline)
+      if (transaction.docChanged) {
+        ui.onOutline(blocksOf(editor.state).outline)
+        this.measureSoon()
+      }
       this.syncActive()
     })
     this.followSession()
     this.followPointer()
     this.followInputMethod()
+    const resize = new ResizeObserver(() => this.measureSoon())
+    resize.observe(mount)
+    this.cleanups.push(() => resize.disconnect())
   }
 
   private behaviour(): Extension {
     const run = (command: Command) => () => command(this.editor.state, this.editor.view.dispatch, this.editor.view)
+    const tab = (direction: 1 | -1) => () => tabToCell(this.editor.view, this.kinds, direction)
     const shift = (direction: 1 | -1) => () => {
       const shot = commands.shotAround(this.editor.state.selection.$head)
       if (shot) this.actions.shift(String(shot.attrs.id), direction)
       return shot !== null
     }
+    const layout = () => this.layout
     return Extension.create({
       name: 'juben',
       priority: 1000,
@@ -101,12 +124,14 @@
         Enter: run(commands.enter),
         'Shift-Enter': run(commands.splitField),
         'Mod-Enter': run(commands.nextShot),
-        Backspace: run(commands.backspace('script')),
+        Backspace: () => run(commands.backspace(this.layout))(),
         Delete: run(commands.forwardDelete),
+        Tab: tab(1),
+        'Shift-Tab': tab(-1),
         'Alt-ArrowUp': shift(-1),
         'Alt-ArrowDown': shift(1),
       }),
-      addInputRules: () => [shotMarkerRule(), kindLabelRule(() => 'script')],
+      addInputRules: () => [shotMarkerRule(), kindLabelRule(layout)],
       addProseMirrorPlugins: () => [blocksPlugin(), idsPlugin(), writersPlugin((names) => this.ui.onBlocked(names))],
     })
   }
@@ -163,9 +188,54 @@
   private syncActive(): void {
     if (this.pointerDown || this.editor.isDestroyed) return
     const { state, view } = this.editor
-    const shot = commands.shotAround(state.selection.$head)
+    const { $head } = state.selection
+    const shot = commands.shotAround($head)
     const activeId = shot ? String(shot.attrs.id) : null
-    if (activeId !== blocksOf(state).activeId) view.dispatch(changeBlocks(state.tr, { activeId }))
+    if (activeId === blocksOf(state).activeId) return
+    const top = () => (shot ? (view.nodeDOM($head.before(1)) as HTMLElement).getBoundingClientRect().top : 0)
+    const before = top()
+    view.dispatch(changeBlocks(state.tr, { activeId }))
+    // 上面的镜收起时下面会往上跳，滚回来，让正在写的这一镜停在原处。
+    if (this.layout === 'table') this.scroller.scrollTop += top() - before
+    this.measureSoon()
+  }
+
+  private drag(id: string, event: PointerEvent): void {
+    const { picked } = blocksOf(this.editor.state)
+    const ids = picked.has(id) ? picked : [id]
+    startDrag(this.editor.view, this.scroller, event, (index) =>
+      this.actions.moveTo(this.actions.indexesOf(ids), index),
+    )
+  }
+
+  /** 按住 Shift 勾选时，把上一次勾选到这一镜之间的都勾上。 */
+  private pick(id: string, isPicked: boolean, range: boolean): void {
+    const { outline, picked } = blocksOf(this.editor.state)
+    const order = outline.segments.flatMap(({ shots }) => shots.map((shot) => shot.id))
+    const [from, to] = [order.indexOf(this.lastPicked ?? id), order.indexOf(id)].sort((a, b) => a - b)
+    const touched = range && from! >= 0 ? order.slice(from, to! + 1) : [id]
+    const next = new Set(picked)
+    for (const item of touched) {
+      if (isPicked) next.add(item)
+      else next.delete(item)
+    }
+    this.lastPicked = id
+    this.setPicked(next)
+  }
+
+  setPicked(picked: ReadonlySet<string>): void {
+    this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { picked }))
+    this.ui.onPicked(picked)
+  }
+
+  setLayout(layout: Layout, kinds: readonly FieldKind[]): void {
+    const { dom } = this.editor.view
+    this.layout = layout
+    this.kinds = kinds
+    dom.dataset.layout = layout
+    dom.dataset.kinds = kinds.join(' ')
+    dom.style.setProperty('--columns', columnsOf(kinds))
+    this.measureSoon()
   }
 
   /** 把某个内容块滚动到最上面。 */
@@ -174,7 +244,21 @@
     if (pos !== null) (this.editor.view.nodeDOM(pos) as HTMLElement).scrollIntoView({ block: 'start' })
   }
 
+  /** 分镜表里超过四行的先收起，标出哪些镜有「展开」按钮。等这一帧排好版再量。 */
+  private measureSoon(): void {
+    if (this.measuring || this.layout !== 'table') return
+    this.measuring = requestAnimationFrame(() => {
+      this.measuring = 0
+      const closed = [...this.editor.view.dom.querySelectorAll('.shot:not(.is-open, .is-active)')]
+      const long = closed.map((shot) =>
+        [...shot.querySelectorAll('.shot-body > p')].some((line) => line.scrollHeight > line.clientHeight + 1),
+      )
+      closed.forEach((shot, i) => shot.classList.toggle('is-long', long[i]))
+    })
+  }
+
   destroy(): void {
+    cancelAnimationFrame(this.measuring)
     for (const cleanup of this.cleanups) cleanup()
     this.writing.clear()
     this.editor.destroy()
```

- [ ] **Step 8: 写分镜表的排版**

修改 `apps/web/src/styles/editor.css`：

```diff
--- a/apps/web/src/styles/editor.css
+++ b/apps/web/src/styles/editor.css
@@ -138,7 +138,8 @@
 
 /* ---------- 镜的控件 ---------- */
 .script-editor {
-  & .shot-head {
+  & .shot-head,
+  & .shot-cells {
     user-select: none;
   }
   & .seconds-input,
@@ -184,7 +185,7 @@
     stroke-linecap: round;
     stroke-linejoin: round;
   }
-  & .block-more {
+  & :is(.block-more, .shot-grip) {
     display: inline-flex;
     align-items: center;
     justify-content: center;
@@ -199,12 +200,16 @@
       color: var(--foreground);
     }
   }
-  /* 这个图标是几个点，线要粗一些才看得清。 */
-  & .block-more svg {
+  /* 这两个图标是几个点，线要粗一些才看得清。 */
+  & :is(.block-more, .shot-grip) svg {
     stroke-width: 3;
   }
+  & .shot-grip {
+    cursor: grab;
+    touch-action: none;
+  }
   /* 只读或断线时，会改内容的控件不能点。 */
-  &[contenteditable='false'] :is(.seconds-input, .shot-size) {
+  &[contenteditable='false'] :is(.seconds-input, .shot-size, .shot-grip, .shot-add) {
     pointer-events: none;
   }
   &[contenteditable='false'] .shot .block-more {
@@ -251,12 +256,18 @@
     display: flex;
     align-items: center;
     gap: 0.4rem;
+    & .shot-pick {
+      display: none;
+    }
     & .shot-size {
       width: 5.5rem;
     }
     & .block-more {
       margin-left: auto;
     }
+  }
+  & .shot-cells {
+    display: none;
   }
   & .shot-body {
     grid-area: 2 / 2;
@@ -285,6 +296,189 @@
   /* 没写内容的镜头、音效行，只在光标进到这一镜时才显示。 */
   & .shot:not(.is-active) p[data-kind]:not([data-kind='visual']):has(> br:only-child) {
     display: none;
+  }
+}
+
+/* ---------- 分镜表 ---------- */
+.script-editor[data-layout='table'] {
+  font-size: 14px;
+  line-height: 1.7;
+  padding-bottom: 40vh;
+  min-width: 860px;
+  /* 跳到某一镜时，给盖在上面的表头留位置。 */
+  & > * {
+    scroll-margin-top: 2.25rem;
+  }
+  & > :is(p, h1, h2, h3, h4, ul, ol, blockquote, pre, hr, table, .tableWrapper) {
+    max-width: none;
+    margin: 0;
+    padding: 0.4rem 1rem;
+    color: var(--muted-foreground);
+    border-bottom: 1px solid var(--border);
+  }
+  & > :is(ul, ol) {
+    padding-left: 2.4rem;
+  }
+  & .segment {
+    padding: 0.5rem 0.5rem 0.5rem 1rem;
+    background: var(--secondary);
+    border-bottom: 1px solid var(--border);
+    font-size: 15px;
+  }
+  & .shot {
+    display: grid;
+    grid-template-columns: var(--columns);
+    grid-template-rows: auto;
+    position: relative;
+    background: var(--panel);
+    border-bottom: 1px solid var(--border);
+    &::before {
+      content: attr(data-no);
+      grid-column: no;
+      grid-row: 1 / -1;
+      padding-top: 0.45rem;
+      text-align: center;
+      font-weight: 600;
+      font-variant-numeric: tabular-nums;
+    }
+    &.is-picked {
+      background: color-mix(in oklab, var(--primary) 10%, var(--panel));
+    }
+  }
+  & :is(.shot-head, .shot-body, .shot-cells) {
+    display: contents;
+  }
+  & .shot-pick {
+    grid-column: pick;
+    grid-row: 1 / -1;
+    display: flex;
+    align-items: flex-start;
+    padding: 0.35rem 0 0 0.25rem;
+    & input {
+      width: 15px;
+      height: 15px;
+      margin-top: 6px;
+      accent-color: var(--primary);
+    }
+  }
+  & .shot-size {
+    grid-column: size;
+    grid-row: 1 / -1;
+    margin-top: 0.35rem;
+    align-self: start;
+  }
+  & .shot-seconds {
+    grid-column: seconds;
+    grid-row: 1 / -1;
+    padding-top: 0.35rem;
+    white-space: nowrap;
+  }
+  & .block-more {
+    grid-column: more;
+    grid-row: 1 / -1;
+    margin-top: 0.35rem;
+  }
+  & .shot-cell {
+    grid-row: 1 / -1;
+    border-left: 1px solid var(--border);
+    cursor: text;
+  }
+  & p[data-kind] {
+    grid-row: 1 / -1;
+    align-self: start;
+    padding: 0.45rem 0.6rem;
+    min-width: 0;
+  }
+  & p[data-kind] + p[data-kind] {
+    padding-top: 0.45rem;
+  }
+  & :is(p[data-kind='visual'], [data-cell='visual']) {
+    grid-column: visual;
+  }
+  & :is(p[data-kind='camera'], [data-cell='camera']) {
+    grid-column: camera;
+  }
+  & :is(p[data-kind='sound'], [data-cell='sound']) {
+    grid-column: sound;
+  }
+  & :is(p[data-kind='dialogue'], [data-cell='dialogue']) {
+    grid-column: dialogue;
+  }
+  & :is(p[data-kind='note'], [data-cell='note']) {
+    grid-column: note;
+  }
+  &:not([data-kinds~='visual']) :is(p[data-kind='visual'], [data-cell='visual']),
+  &:not([data-kinds~='camera']) :is(p[data-kind='camera'], [data-cell='camera']),
+  &:not([data-kinds~='sound']) :is(p[data-kind='sound'], [data-cell='sound']),
+  &:not([data-kinds~='dialogue']) :is(p[data-kind='dialogue'], [data-cell='dialogue']),
+  &:not([data-kinds~='note']) :is(p[data-kind='note'], [data-cell='note']) {
+    display: none;
+  }
+
+  /* 超过四行先收起。下面的留白用 margin，否则第五行会露出一截。 */
+  & .shot:not(.is-open, .is-active) p[data-kind] {
+    max-height: calc(4lh + 0.45rem);
+    padding-bottom: 0;
+    margin-bottom: 0.45rem;
+    overflow: hidden;
+  }
+  & .shot-expand {
+    display: none;
+    position: absolute;
+    right: 44px;
+    bottom: 2px;
+    z-index: 2;
+    padding: 0 0.5rem;
+    border-radius: 6px;
+    font-size: 12px;
+    background: var(--secondary);
+    color: var(--muted-foreground);
+    &::before {
+      content: '展开';
+    }
+  }
+  & .shot.is-long:not(.is-active) .shot-expand {
+    display: block;
+  }
+  /* 别人的光标在收起的那几行里时，名字会单独露出来盖住文字。 */
+  & .shot.is-long:not(.is-open, .is-active) .collaboration-carets__label {
+    display: none;
+  }
+  & .shot.is-open .shot-expand::before {
+    content: '收起';
+  }
+
+  /* 行与行之间悬停出现「+」。热区只占上下各 4 像素，不挡住下一行的文字。 */
+  & .shot-add {
+    position: absolute;
+    left: 0;
+    right: 0;
+    bottom: -4px;
+    height: 8px;
+    z-index: 3;
+    display: flex;
+    align-items: center;
+    justify-content: center;
+    opacity: 0;
+    color: var(--primary-foreground);
+    & svg {
+      background: var(--primary);
+      border-radius: 50%;
+      padding: 2px;
+    }
+    &::before {
+      content: '';
+      position: absolute;
+      inset-inline: 0;
+      top: 3px;
+      border-top: 2px solid var(--primary);
+    }
+    & svg {
+      position: relative;
+    }
+    &:is(:hover, :focus-visible) {
+      opacity: 1;
+    }
   }
 }
 
@@ -331,3 +525,17 @@
   white-space: nowrap;
   user-select: none;
 }
+.drop-line {
+  position: fixed;
+  z-index: 50;
+  height: 0;
+  border-top: 3px solid var(--primary);
+  pointer-events: none;
+}
+.is-dragging {
+  cursor: grabbing;
+  user-select: none;
+  & .script-editor {
+    pointer-events: none;
+  }
+}
```

- [ ] **Step 9: 加上换视图、列开关和批量条**

修改 `apps/web/src/script/top-bar.tsx`：

```diff
--- a/apps/web/src/script/top-bar.tsx
+++ b/apps/web/src/script/top-bar.tsx
@@ -2,6 +2,7 @@
 import { api, scriptTitle, targetSeconds } from '@juben/contract'
 import { formatSeconds, parseSeconds } from '@juben/script'
 import { useQuery } from '@tanstack/react-query'
+import { Fragment } from 'react'
 import { Link } from 'wouter'
 import { z } from 'zod'
 import { useStore } from 'zustand'
@@ -17,6 +18,9 @@
 import type { Opened } from './editor/editor.ts'
 import { isEditable } from './session.ts'
 
+export const VIEWS = { script: '剧本', table: '分镜表' } as const
+export type View = keyof typeof VIEWS
+
 /** 输入「12」「12.5 秒」都行。 */
 const targetText = z
   .string()
@@ -25,9 +29,11 @@
 interface TopBarProps {
   scriptId: string
   opened: Opened
+  view: View
+  onView: (view: View) => void
 }
 
-export function TopBar({ scriptId, opened }: TopBarProps) {
+export function TopBar({ scriptId, opened, view, onView }: TopBarProps) {
   const state = useStore(opened.session.store)
   const { title, defaultTarget } = state
   const script = useQuery({
@@ -66,6 +72,24 @@
       <h1 className="max-w-72 truncate font-semibold" title={title}>
         {title}
       </h1>
+      <nav aria-label="视图" className="flex items-center gap-1 text-sm text-muted-foreground">
+        {(Object.keys(VIEWS) as View[]).map((name, index) => (
+          <Fragment key={name}>
+            {index > 0 && <span aria-hidden>›</span>}
+            <button
+              type="button"
+              aria-current={view === name ? 'page' : undefined}
+              onClick={() => onView(name)}
+              className={cn(
+                'rounded-md px-2.5 py-1 hover:text-foreground',
+                view === name && 'bg-secondary font-medium text-foreground',
+              )}
+            >
+              {VIEWS[name]}
+            </button>
+          </Fragment>
+        ))}
+      </nav>
       <div className="ml-auto flex items-center gap-2">
         <SaveStatus opened={opened} />
         <People opened={opened} />
```

修改 `apps/web/src/script/tools.tsx`：

```diff
--- a/apps/web/src/script/tools.tsx
+++ b/apps/web/src/script/tools.tsx
@@ -1,13 +1,17 @@
 import { Redo02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
-import type { Outline } from '@juben/script'
+import { FIELD_KINDS, KIND_LABELS, SHOT_SIZES } from '@juben/script'
+import type { FieldKind, Outline } from '@juben/script'
 import type { Command } from '@tiptap/pm/state'
 import { toast } from 'sonner'
+import { useStore } from 'zustand'
 import { Button } from '@/components/ui/button.tsx'
 import type { ButtonProps } from '@/components/ui/button.tsx'
 import { Icon } from '@/components/ui/icon.tsx'
-import { Menu, MenuItem, MenuSeparator, SubMenu } from '@/components/ui/menu.tsx'
+import { Menu, MenuCheck, MenuItem, MenuSeparator, SubMenu } from '@/components/ui/menu.tsx'
+import { usePreferences } from '@/lib/preferences.ts'
 import { headingToSegment, newSegment, toShots, whyNotToShots } from './editor/commands.ts'
 import type { Opened } from './editor/editor.ts'
+import { isEditable } from './session.ts'
 
 /** 按下按钮时不抢走正文里的光标。 */
 const ToolButton = (props: ButtonProps) => (
@@ -57,6 +61,20 @@
         <Icon icon={Redo02Icon} />
       </ToolButton>
     </div>
+  )
+}
+
+export function ColumnMenu({ kinds }: { kinds: readonly FieldKind[] }) {
+  const toggle = (kind: FieldKind, shown: boolean) =>
+    usePreferences.setState(({ columns }) => ({ columns: { ...columns, [kind]: shown } }))
+  return (
+    <Menu trigger={<ToolButton>列</ToolButton>}>
+      {FIELD_KINDS.map((kind) => (
+        <MenuCheck key={kind} checked={kinds.includes(kind)} onCheckedChange={(shown) => toggle(kind, shown)}>
+          {KIND_LABELS[kind]}
+        </MenuCheck>
+      ))}
+    </Menu>
   )
 }
 
@@ -134,3 +152,48 @@
     </>
   )
 }
+
+interface BatchBarProps {
+  opened: Opened
+  outline: Outline
+  picked: ReadonlySet<string>
+}
+
+/** 勾选了几镜以后出现，对它们一起操作。 */
+export function BatchBar({ opened, outline, picked }: BatchBarProps) {
+  const { actions } = opened.editor
+  // 勾选以后被别人删掉的不算。
+  const ids = outline.segments.flatMap(({ shots }) => shots.map(({ id }) => id)).filter((id) => picked.has(id))
+  const canEdit = useStore(opened.session.store, isEditable)
+  if (ids.length === 0 || !canEdit) return null
+  const clear = () => opened.editor.setPicked(new Set())
+  return (
+    <div
+      role="toolbar"
+      aria-label="批量操作"
+      className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border bg-card p-1.5 pl-3 shadow-float"
+    >
+      <span className="mr-2 text-[13px] whitespace-nowrap">已选 {ids.length} 镜</span>
+      <Menu trigger={<ToolButton>改景别</ToolButton>}>
+        {SHOT_SIZES.map((size) => (
+          <MenuItem key={size} onSelect={() => actions.setSize(ids, size)}>
+            {size}
+          </MenuItem>
+        ))}
+        <MenuSeparator />
+        <MenuItem onSelect={() => actions.setSize(ids, null)}>不选</MenuItem>
+      </Menu>
+      <Menu trigger={<ToolButton>移到</ToolButton>}>
+        {segmentItems(outline, (target) => actions.moveToSegment(ids, target))}
+      </Menu>
+      <ToolButton onClick={() => actions.duplicate(actions.indexesOf(ids))}>复制</ToolButton>
+      <ToolButton
+        className="text-destructive"
+        onClick={() => removeBlocks(opened, actions.indexesOf(ids), `${ids.length} 镜`)}
+      >
+        删除
+      </ToolButton>
+      <ToolButton onClick={clear}>取消</ToolButton>
+    </div>
+  )
+}
```

修改 `apps/web/src/script/page.tsx`：

```diff
--- a/apps/web/src/script/page.tsx
+++ b/apps/web/src/script/page.tsx
@@ -1,26 +1,31 @@
-import { formatTotal } from '@juben/script'
-import type { Outline } from '@juben/script'
-import { useEffect, useRef, useState } from 'react'
+import { FIELD_KINDS, formatTotal, KIND_LABELS } from '@juben/script'
+import type { FieldKind, Outline } from '@juben/script'
+import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
 import { toast } from 'sonner'
-import { Link } from 'wouter'
+import { Link, useSearchParams } from 'wouter'
 import { useStore } from 'zustand'
 import { Notice } from '@/components/notice.tsx'
 import { Button } from '@/components/ui/button.tsx'
 import { queryClient } from '@/lib/api.ts'
 import { useSignedIn } from '@/lib/me.ts'
+import { usePreferences } from '@/lib/preferences.ts'
+import { columnsOf, visibleKinds } from './editor/columns.ts'
 import { ScriptEditor } from './editor/editor.ts'
 import type { Opened } from './editor/editor.ts'
 import { isEditable, ScriptSession } from './session.ts'
-import { BlockMenu, EditTools, SegmentTabs } from './tools.tsx'
-import { TopBar } from './top-bar.tsx'
+import { BatchBar, BlockMenu, ColumnMenu, EditTools, SegmentTabs } from './tools.tsx'
+import { TopBar, VIEWS } from './top-bar.tsx'
+import type { View } from './top-bar.tsx'
 
 const EMPTY: Outline = { segments: [], segmentCount: 0, shotCount: 0, totalTenths: 0 }
 
 export function ScriptPage({ scriptId }: { scriptId: string }) {
   const { id, name, color } = useSignedIn().user
   const mount = useRef<HTMLDivElement>(null)
+  const scroller = useRef<HTMLDivElement>(null)
   const [opened, setOpened] = useState<Opened | null>(null)
   const [outline, setOutline] = useState(EMPTY)
+  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
   const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
 
   useEffect(() => {
@@ -28,8 +33,9 @@
     const session = new ScriptSession(scriptId, { id, name, color }, () =>
       queryClient.invalidateQueries({ queryKey: ['me'] }),
     )
-    const editor = new ScriptEditor(mount.current!, session, {
+    const editor = new ScriptEditor(mount.current!, scroller.current!, session, {
       onOutline: setOutline,
+      onPicked: setPicked,
       onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
       openMenu: (blockId, anchor) => setMenu({ id: blockId, anchor }),
     })
@@ -41,14 +47,31 @@
     }
   }, [scriptId, id, name, color])
 
+  const [params, setParams] = useSearchParams()
+  const view = (params.get('view') ?? 'script') in VIEWS ? ((params.get('view') ?? 'script') as View) : 'script'
+  const columns = usePreferences((state) => state.columns)
+  const hasDialogue = outline.segments.some(({ shots }) => shots.some(({ texts }) => texts.dialogue.length > 0))
+  const kinds = useMemo(() => visibleKinds(columns, hasDialogue), [columns, hasDialogue])
+
+  const show = (next: View) => setParams({ view: next }, { replace: true })
+  useLayoutEffect(() => {
+    opened?.editor.setLayout(view, kinds)
+  }, [opened, view, kinds])
+
   return (
     <div className="relative flex h-full flex-col">
       {opened ? (
-        <Chrome opened={opened} scriptId={scriptId} outline={outline} />
+        <Chrome opened={opened} scriptId={scriptId} view={view} outline={outline} kinds={kinds} onView={show} />
       ) : (
         <div className="h-24 border-b bg-panel" />
       )}
-      <div ref={mount} className="min-h-0 flex-1 overflow-auto" />
+      <div className="relative min-h-0 flex-1">
+        <div ref={scroller} className="h-full overflow-auto">
+          {view === 'table' && <TableHead kinds={kinds} />}
+          <div ref={mount} />
+        </div>
+        {opened && view === 'table' && <BatchBar opened={opened} outline={outline} picked={picked} />}
+      </div>
       <footer className="flex h-8 shrink-0 items-center border-t bg-panel px-4 text-[13px] text-muted-foreground tabular-nums">
         {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
       </footer>
@@ -81,19 +104,23 @@
 interface ChromeProps {
   opened: Opened
   scriptId: string
+  view: View
   outline: Outline
+  kinds: readonly FieldKind[]
+  onView: (view: View) => void
 }
 
 /** 正文上面的几行：顶栏、提示、格标签和工具。 */
-function Chrome({ opened, scriptId, outline }: ChromeProps) {
+function Chrome({ opened, scriptId, view, outline, kinds, onView }: ChromeProps) {
   const state = useStore(opened.session.store)
   const canEdit = isEditable(state)
   return (
     <>
-      <TopBar scriptId={scriptId} opened={opened} />
+      <TopBar scriptId={scriptId} opened={opened} view={view} onView={onView} />
       <Banner opened={opened} />
       <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
         <SegmentTabs outline={outline} onOpen={(blockId) => opened.editor.reveal(blockId)} />
+        {view === 'table' && <ColumnMenu kinds={kinds} />}
         {canEdit && <EditTools opened={opened} />}
         {state.phase === 'ready' && !state.canEdit && <span className="text-[13px] text-muted-foreground">只读</span>}
       </div>
@@ -123,3 +150,28 @@
     </p>
   )
 }
+
+const HEADS = [
+  ['no', '镜'],
+  ['size', '景别'],
+  ['seconds', '时长'],
+] as const
+
+function TableHead({ kinds }: { kinds: readonly FieldKind[] }) {
+  const heads = [
+    ...HEADS,
+    ...FIELD_KINDS.filter((kind) => kinds.includes(kind)).map((kind) => [kind, KIND_LABELS[kind]] as const),
+  ]
+  return (
+    <div
+      className="sticky top-0 z-10 grid h-9 min-w-[860px] items-center border-b bg-panel text-[13px] text-muted-foreground"
+      style={{ gridTemplateColumns: columnsOf(kinds) }}
+    >
+      {heads.map(([column, label]) => (
+        <span key={column} style={{ gridColumn: column }} className={column === 'no' ? 'text-center' : 'px-2.5'}>
+          {label}
+        </span>
+      ))}
+    </div>
+  )
+}
```

- [ ] **Step 10: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test table.spec
```

预期：通过，显示 `7 passed`。

- [ ] **Step 11: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 分镜表"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
