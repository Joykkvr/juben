# Task 14: 打开剧本，几个人一起写

> 第 14 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 14 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 点开剧本就能写，几个窗口同时改会自动合并，能看到别人的光标和名字；断网时锁住，恢复后自动接上；顶上显示保存到了哪。

**怎么验证：** `pnpm e2e`，新增 12 条。

**Files:**

- Create: `apps/web/src/script/provider.ts` — 和主机的连接，拼字时暂缓合并
- Create: `apps/web/src/script/session.ts` — 一份打开的剧本：连接、保存状态、在线的人、升级
- Create: `apps/web/src/script/editor/blocks.ts` — 把镜号、合计、谁在写挂到内容块上
- Create: `apps/web/src/script/editor/dom.ts` — 编辑器里建网页元素的小工具
- Create: `apps/web/src/script/editor/writing.ts` — 告诉别人我正在写哪一镜
- Create: `apps/web/src/script/editor/guards.ts` — 拦下会弄丢别人正在写的内容的操作
- Create: `apps/web/src/script/editor/input-rules.ts` — 输入「镜头：」「1（2.5s）」时自动识别
- Create: `apps/web/src/script/editor/views.ts` — 镜、格、说明文字在页面上的样子
- Create: `apps/web/src/script/editor/editor.ts` — 组装编辑器，接上协作和页面
- Create: `apps/web/src/styles/editor.css` — 剧本视图的排版
- Create: `apps/web/src/script/tools.tsx` — 格标签和工具按钮
- Create: `apps/web/src/script/top-bar.tsx` — 顶栏：剧本名、目标时长、保存状态、在线的人
- Create: `apps/web/src/script/page.tsx` — 剧本页：剧本视图、提示条、底部合计
- Modify: `apps/web/src/styles/index.css:3`
- Modify: `apps/web/src/lib/format.ts:4,7`
- Modify: `apps/web/src/app.tsx:14,43`
- Test: `apps/web/e2e/editor.ts` — 在编辑器里找镜、放光标、比较两个窗口
- Test: `apps/web/e2e/writing.spec.ts` — 一个人写：回车、退格、切镜、时长
- Test: `apps/web/e2e/together.spec.ts` — 几个人同时写、断线、撤销、只读

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/contract/src/collab.ts
const BEAT_TIMEOUT_MS = 8_000
const documentName: (scriptId: string) => string
const presenceSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), color: z.string() }),
  writing: z.array(z.string()).catch([]),
})
const serverMessageSchema: z.ZodType<ServerMessage>
type Presence = { user: { id: string; name: string; color: string }; writing: string[] }
type ServerMessage =
  | { t: 'beat' }
  | { t: 'dirty'; rev: number }
  | { t: 'saved'; rev: number; at: string }
  | { t: 'save-failed'; reason: string }
  | { t: 'state'; canEdit: boolean; title: string; defaultTarget: number; version: string; format: number }
  | { t: 'gone' }
const WRITING_WINDOW_MS = 30_000

// packages/contract/src/common.ts
const scriptTitle = label('剧本名', 120)
const targetSeconds = z.number().min(0.1, '目标时长至少 0.1 秒').max(600, '目标时长最多 600 秒')

// packages/contract/src/routes.ts
const paths: {
  health: string
  collab: string
  assets: string
  asset: (id: string) => string
  thumbnail: (id: string) => string
  excel: (scriptId: string) => string
}
type Person = { id: string; name: string; color: string }
const api: Record<'trashScript' | 'script' | 'updateScript', Route>

// packages/script/src/ids.ts
function newId(): string

// packages/script/src/kinds.ts
const FIELD_KINDS: readonly ['visual', 'camera', 'sound', 'dialogue', 'note']
const KIND_LABELS: Record<FieldKind, string>
const SHOT_SIZES: readonly ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写']
type FieldKind = (typeof FIELD_KINDS)[number]

// packages/script/src/markdown/syntax.ts
function matchShotMarker(line: string): ShotMarker | null
interface ShotMarker {
  seconds: number | null
  /** undefined 表示标记里没写景别，要从文字里认；null 表示写明了「无」。 */
  size: ShotSize | null | undefined
  /** 和标记写在同一行的内容。 */
  rest: string
}

// packages/script/src/nodes.ts
function createExtensions(overrides: NodeOverrides = {}): Extensions
const Segment: Node<any, any>
const Shot: Node<any, any>
interface NodeOverrides {
  segment?: Node
  shot?: Node
  field?: Node
  shotImage?: Node
}

// packages/script/src/outline.ts
function buildOutline(doc: PMNode, defaultTarget: number): Outline
interface Outline {
  segments: OutlineSegment[]
  /** 格数，不含「未分格」。 */
  segmentCount: number
  shotCount: number
  totalTenths: number
}
function readShot(node: PMNode): ShotContent
interface ShotContent {
  id: string
  seconds: number | null
  size: ShotSize | null
  /** 每类文字按出现顺序排列，空段落不算。 */
  texts: Record<FieldKind, string[]>
  images: string[]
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

// packages/script/src/seconds.ts
const DEFAULT_TARGET_SECONDS = 15
function formatTotal(tenths: number): string
function toTenths(seconds: number): number
function formatSeconds(seconds: number): string
function parseSeconds(input: string): number | null

// packages/script/src/undo.ts
class ScriptUndoManager extends Y.UndoManager {
  constructor(content: Y.XmlFragment)
  edit(work: () => void): void
  move(indexes: readonly number[], to: number): boolean
}

// packages/script/src/ydoc.ts
const contentOf: (ydoc: Y.Doc) => Y.XmlFragment
const FORMAT_VERSION = 1
const WITH_ID: ReadonlySet<string>
const CONTENT_FIELD = 'content'

// apps/web/e2e/host.ts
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
const test: TestType<{ host: Host }>
interface Person {
  page: Page
  call: ReturnType<typeof createClient>
}

// apps/web/e2e/samples.ts
const small: (...groups: string[]) => string

// apps/web/src/components/ask.tsx
const askText: (
  question: Omit<Question, 'answer' | 'danger'> & Required<Pick<Question, 'text'>>,
) => Promise<string | null>
interface Question {
  title: string
  description?: ReactNode
  /** 有 text 时要填一行字，没有就只是确认。 */
  text?: { label: string; initial?: string; schema: z.ZodType<string, string> }
  action: string
  danger?: boolean
  answer: (value: string | null) => void
}

// apps/web/src/components/avatar.tsx
const Avatar: ({ person }: { person: Pick<Person, 'name' | 'color'> }) => JSX.Element

// apps/web/src/components/notice.tsx
const Notice: ({ title, children }: { title: string; children?: ReactNode }) => JSX.Element

// apps/web/src/components/shell.tsx
function UserMenu(): JSX.Element

// apps/web/src/components/ui/button.tsx
function Button({ className, variant, size, asChild, ...props }: ButtonProps): JSX.Element
type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }

// apps/web/src/components/ui/icon.tsx
const Icon: ({ icon, size = 16 }: { icon: IconSvgElement; size?: number }) => JSX.Element

// apps/web/src/components/ui/menu.tsx
function Menu({ trigger, children }: MenuProps): JSX.Element
const MenuItem: ({
  className,
  danger,
  ...props
}: ComponentProps<typeof Primitive.Item> & { danger?: boolean }) => JSX.Element
interface MenuProps {
  /** 点它打开菜单。 */
  trigger: ReactNode
  children: ReactNode
}

// apps/web/src/lib/api.ts
const call: <P extends ZodType, B extends ZodType, R extends ZodType>(
  route: Route<P, B, R>,
  ...[input]: Args<Input<P, B>>
) => Promise<output<R>>
function useAction(): { run: (work: () => Promise<unknown>) => void; isPending: boolean }
const queryClient: QueryClient

// apps/web/src/lib/cn.ts
const cn: (...inputs: ClassValue[]) => string

// apps/web/src/lib/me.ts
const useSignedIn: () => Me

// apps/web/src/script/editor/commands.ts
const SPLIT_META = 'juben:split'
function createShot(schema: Schema, attrs: Record<string, unknown> = {}, fields: PMNode[] = []): PMNode
const shotAround: ($pos: ResolvedPos) => PMNode | null
type Layout = 'script' | 'table'
const headingToSegment: (state, dispatch) => boolean
const newSegment: (state, dispatch) => true
const toShots: (state, dispatch) => boolean
function whyNotToShots(state: EditorState): string | null
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/web/e2e/editor.ts
const editorOf: (page: Page) => Locator
function openScript(page: Page, id: string): Promise<void>
function openTogether(host: Host, markdown: string): Promise<[Page, Page]>
const shotAt: (page: Page, no: number) => Locator
const cell: (page: Page, no: number, kind = 'visual') => Locator
const textOf: (target: Locator) => Promise<string>
const same: (a: Page, b: Page) => Promise<void>
const visuals: (page: Page) => Promise<string[]>
function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void>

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

// apps/web/src/script/editor/dom.ts
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K]

// apps/web/src/script/editor/editor.ts
interface Opened {
  session: ScriptSession
  editor: ScriptEditor
}
class ScriptEditor {
  readonly editor: Editor
  constructor(mount: HTMLElement, session: ScriptSession, ui: EditorUi)
  reveal(id: string): void
  destroy(): void
}
interface EditorUi {
  /** 别人正在写，操作被拦下。 */
  onBlocked(names: string[]): void
  onOutline(outline: Outline): void
}

// apps/web/src/script/session.ts
const isEditable: ({ phase, online, canEdit }: SessionState) => boolean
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

---

- [x] **Step 1: 写测试**

`e2e/editor.ts` 里的 `caret` 放好光标前会等 50 毫秒：编辑器刚拿到焦点时，会把自己记着的光标位置放回来。真人用鼠标点击不受影响，只有脚本直接改选区才要等。

新建 `apps/web/e2e/editor.ts`：

```ts
import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import type { Host } from './host.ts'

export const editorOf = (page: Page): Locator => page.locator('.script-editor')

export async function openScript(page: Page, id: string): Promise<void> {
  await page.goto(`/scripts/${id}`)
  await page.locator('.script-editor[contenteditable=true]').waitFor({ state: 'attached' })
}

/** 建一份剧本，管理员和「小林」一起打开。 */
export async function openTogether(host: Host, markdown: string): Promise<[Page, Page]> {
  const id = await host.script(markdown)
  const people = [await host.owner(), await host.member('小林')]
  await Promise.all(people.map(({ page }) => openScript(page, id)))
  return [people[0]!.page, people[1]!.page]
}

/** 第几镜，从 1 数起，按整份剧本的顺序。 */
export const shotAt = (page: Page, no: number): Locator => page.locator('.shot').nth(no - 1)
export const cell = (page: Page, no: number, kind = 'visual'): Locator =>
  shotAt(page, no).locator(`p[data-kind=${kind}]`).first()

/** 正文里的文字，不算别人光标上的名字。 */
export const textOf = (target: Locator): Promise<string> =>
  target.evaluate((element) => {
    const copy = element.cloneNode(true) as Element
    for (const caret of copy.querySelectorAll('.collaboration-carets__caret')) caret.remove()
    return (copy.textContent ?? '').replaceAll('\u2060', '')
  })

/** 等两个窗口的正文变得一样。 */
export const same = (a: Page, b: Page): Promise<void> =>
  expect.poll(async () => (await textOf(editorOf(a))) === (await textOf(editorOf(b)))).toBe(true)

/** 每一镜的画面文字，按顺序。 */
export const visuals = async (page: Page): Promise<string[]> =>
  Promise.all((await page.locator('.shot').all()).map((shot) => textOf(shot.locator('p[data-kind=visual]').first())))

/** 把光标放到一段文字的开头或末尾。 */
export async function caret(target: Locator, edge: 'start' | 'end' = 'end'): Promise<void> {
  await target.evaluate(async (element, toStart) => {
    // 编辑器刚拿到焦点时，会把自己记着的光标位置放回来。等它放完再改，不然刚放好的光标又跳走。
    const editor = element.closest<HTMLElement>('.script-editor')!
    if (document.activeElement !== editor) {
      editor.focus()
      await new Promise((done) => setTimeout(done, 50))
    }
    const range = document.createRange()
    range.selectNodeContents(element)
    range.collapse(toStart)
    const selection = getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
  }, edge === 'start')
  // 编辑器要等浏览器通知选区变了。
  await target.page().waitForTimeout(50)
}
```

新建 `apps/web/e2e/writing.spec.ts`：

```ts
import { caret, cell, editorOf, openScript, shotAt, textOf, visuals } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

test('普通段落切成镜头，从中间再切成两镜', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script('第一段。\n\n第二段。\n\n第三段前半，后半。'))
  await caret(editorOf(page).locator('p', { hasText: '第一段' }), 'start')
  // 选中前两段：从第一段开头到第二段「段」字前面。
  await page.keyboard.press('Shift+ArrowDown')
  for (let i = 0; i < 2; i += 1) await page.keyboard.press('Shift+ArrowRight')
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect(page.locator('.shot')).toHaveCount(2)
  expect(await visuals(page)).toEqual(['第一段。', '第二段。'])

  await caret(editorOf(page).locator('p', { hasText: '第三段' }))
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect(page.locator('.shot')).toHaveCount(3)
  await caret(cell(page, 3))
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowLeft')
  await page.getByRole('button', { name: '切成镜头' }).click()
  await expect.poll(() => visuals(page)).toEqual(['第一段。', '第二段。', '第三段前半，', '后半。'])
})

test('回车分段，空段再回车新建一镜；退格合并', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(small('甲')))
  await caret(cell(page, 1))
  await page.keyboard.press('Enter')
  await page.keyboard.type('第二段')
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveText(['甲', '第二段'])

  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新的一镜')
  await expect(page.locator('.shot')).toHaveCount(2)
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveCount(2)
  expect(await textOf(cell(page, 2))).toBe('新的一镜')
  await expect(shotAt(page, 2)).toHaveAttribute('data-no', '2')

  await caret(shotAt(page, 1).locator('p[data-kind=visual]').nth(1), 'start')
  await page.keyboard.press('Backspace')
  await expect(shotAt(page, 1).locator('p[data-kind=visual]')).toHaveText(['甲第二段'])
})

test('直接打标记也能建镜、改类型', async ({ host }) => {
  const { page } = await host.owner()
  await openScript(page, await host.script(''))
  await editorOf(page).locator('p').first().click()
  await page.keyboard.type('1（2.5s）')
  await page.keyboard.type('门打开。')
  await page.keyboard.press('Enter')
  await page.keyboard.type('对白：走吧')
  await expect(page.locator('.shot')).toHaveCount(1)
  await expect(page.getByLabel('时长，秒')).toHaveValue('2.5')
  expect(await textOf(cell(page, 1))).toBe('门打开。')
  expect(await textOf(cell(page, 1, 'dialogue'))).toBe('走吧')
})
```

新建 `apps/web/e2e/together.spec.ts`：

```ts
import type { Page } from '@playwright/test'
import { api } from '@juben/contract'
import { caret, cell, editorOf, openScript, openTogether, same, shotAt, textOf } from './editor.ts'
import { expect, test } from './host.ts'
import { small } from './samples.ts'

/** 模拟中文输入法：先出现拼音，选字后变成汉字。 */
async function inputMethod(page: Page) {
  const session = await page.context().newCDPSession(page)
  return {
    spell: (text: string) =>
      session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }),
    choose: (text: string) => session.send('Input.insertText', { text }),
  }
}

test('拼音打到一半时，别人改同一镜的其他列、改别的镜，都不打断', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙丙'))
  const ime = await inputMethod(a)
  await caret(cell(a, 2))
  await caret(cell(b, 2, 'camera'))
  for (const word of ['你好', '柜门开了', '绒球']) {
    for (const spelling of ['n', 'ni', 'ni h', 'ni hao']) {
      await ime.spell(spelling)
      await b.keyboard.type('字')
    }
    await ime.choose(word)
  }
  await expect.poll(() => textOf(cell(b, 2))).toBe('乙你好柜门开了绒球')
  await expect.poll(() => textOf(cell(a, 2, 'camera'))).toBe(`固定${'字'.repeat(12)}`)
  await same(a, b)
})

test('拼音还没选字时先收着别人的改动，选完字马上合并', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  const ime = await inputMethod(a)
  await caret(cell(a, 1))
  await ime.spell('hong si')
  await caret(cell(b, 1), 'start')
  await b.keyboard.type('对方写的')
  // 保存状态不受影响。显示「已保存」时，对方写的早就送到这边了。
  await expect(a.getByRole('status').first()).toContainText('已保存')
  expect(await textOf(cell(a, 1))).toBe('甲hong si')
  await ime.choose('红丝')
  await expect.poll(() => textOf(cell(a, 1))).toBe('对方写的甲红丝')
  await same(a, b)
})

test('两个人在同一段里各写 200 字，一个用输入法，400 字都在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  const ime = await inputMethod(a)
  await caret(cell(a, 1))
  await caret(cell(b, 1), 'start')
  for (let i = 0; i < 50; i += 1) {
    await Promise.all([ime.spell('hong si xian').then(() => ime.choose('红丝绒线')), b.keyboard.type('一二三四')])
  }
  const expected = `${'一二三四'.repeat(50)}甲${'红丝绒线'.repeat(50)}`
  await expect.poll(() => textOf(cell(a, 1))).toBe(expected)
  await same(a, b)
})

test('断网时锁住，恢复后自动合并，断网前后写的都在', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  await a.keyboard.type('断网前')
  await a.context().setOffline(true)
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false', { timeout: 10_000 })
  await expect(a.getByRole('alert')).toContainText('和主机断开了')
  await caret(cell(b, 2))
  await b.keyboard.type('断网时别人写的')

  await a.context().setOffline(false)
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
  await expect.poll(() => textOf(cell(a, 2))).toBe('乙断网时别人写的')
  await caret(cell(a, 1))
  await a.keyboard.type('恢复后')
  await expect.poll(() => textOf(cell(b, 1))).toBe('甲断网前恢复后')
  await same(a, b)
})

test('主机卡住但连接没断，8 秒后也锁住，好了以后补上', async ({ host }) => {
  test.skip(process.platform === 'win32', 'Windows 不能让程序停在半路')
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  host.pause()
  await a.keyboard.type('卡住时写的')
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'false', { timeout: 10_000 })
  await expect(a.getByRole('alert')).toContainText('和主机断开了')
  host.resume()
  await expect(editorOf(a)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
  await expect.poll(() => textOf(cell(b, 1))).toBe('甲卡住时写的')
})

test('主机崩溃再启动，页面自己恢复，没存进硬盘的内容补回来', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await caret(cell(a, 1))
  await a.keyboard.type('最后几个字')
  await host.stop()
  await expect(a.getByRole('alert')).toContainText('和主机断开了', { timeout: 10_000 })
  await host.start()
  for (const page of [a, b]) {
    await expect(editorOf(page)).toHaveAttribute('contenteditable', 'true', { timeout: 10_000 })
    await expect.poll(() => textOf(cell(page, 1))).toBe('甲最后几个字')
  }
  await expect(a.getByRole('status').first()).toContainText('已保存', { timeout: 10_000 })
})

test('改成只读立即锁住，停用立即退出', async ({ host }) => {
  const id = await host.script(small('甲乙'))
  const { page } = await host.member('小林')
  const { page: owner } = await host.owner()
  await openScript(page, id)

  await owner.goto('/members')
  await owner.getByLabel('小林 的身份').selectOption('viewer')
  await expect(editorOf(page)).toHaveAttribute('contenteditable', 'false')
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '切成镜头' })).toBeHidden()

  await owner.getByRole('button', { name: '小林 的更多操作' }).click()
  await owner.getByRole('menuitem', { name: '停用' }).click()
  await owner.getByRole('button', { name: '停用' }).click()
  await expect(page.getByRole('heading', { name: '这台电脑还没有加入' })).toBeVisible()
})

test('剧本被删除时，正在看的人立刻知道', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲'))
  const { call } = await host.owner()
  await call(api.trashScript, { params: { id: a.url().match(/scripts\/(\w+)/)![1]! } })
  await expect(b.getByRole('heading', { name: '这份剧本不在了' })).toBeVisible()
})

test('两个人都能看到对方在线、光标和名字，光标不撑高那一行', async ({ host }) => {
  const [a, b] = await openTogether(host, small('甲乙'))
  await expect(a.getByLabel('在线：小林')).toBeVisible()
  const height = async () => (await shotAt(a, 2).boundingBox())!.height
  const before = await height()
  await caret(cell(b, 2))
  await expect(cell(a, 2).locator('.collaboration-carets__label')).toHaveText('小林')
  expect(await height()).toBe(before)
  await b.close()
  await expect(a.getByLabel('在线：小林')).toBeHidden()
})
```

- [x] **Step 2: 运行，确认失败**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test writing.spec together.spec -x
```

预期：失败，`1 failed`。要等几秒到半分钟。加了 `-x`，第一条不通过就停。

- [x] **Step 3: 写和主机的连接**

拼音还没选成字时，先收着别人的改动，选完字再合并。不然两个人写到同一处时，输入法会被打断，把拼音留在正文里。心跳和保存状态不受影响。

新建 `apps/web/src/script/provider.ts`：

```ts
import { HocuspocusProvider, MessageType } from '@hocuspocus/provider'
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding'

/** 正文和光标位置的消息。心跳、保存状态、身份变化不算，任何时候都要马上处理。 */
function changesContent(event: MessageEvent): boolean {
  const decoder = createDecoder(new Uint8Array(event.data as ArrayBuffer))
  readVarString(decoder)
  const type = readVarUint(decoder) as MessageType
  return type === MessageType.Sync || type === MessageType.Awareness
}

/**
 * 拼音还没选成字时，先收着别人的改动，选完字再合并。
 * 不然两个人写到同一处时，输入法会被打断，把拼音留在正文里。
 */
export class PausableProvider extends HocuspocusProvider {
  private held: MessageEvent[] | null = null

  pause(): void {
    this.held ??= []
  }

  resume(): void {
    const held = this.held ?? []
    this.held = null
    for (const event of held) super.onMessage(event)
  }

  override onMessage(event: MessageEvent): void {
    if (this.held && changesContent(event)) this.held.push(event)
    else super.onMessage(event)
  }

  /** 断线后编辑器会锁住，收着的改动不用再等。 */
  override onClose(): void {
    this.resume()
    super.onClose()
  }
}
```

- [x] **Step 4: 写会话**

保存状态、在线的人、只读、升级都从这里取。「已保存」要等主机说写进了硬盘才显示。

新建 `apps/web/src/script/session.ts`：

```ts
import { HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { BEAT_TIMEOUT_MS, documentName, paths, presenceSchema, serverMessageSchema } from '@juben/contract'
import type { Person, Presence, ServerMessage } from '@juben/contract'
import { contentOf, DEFAULT_TARGET_SECONDS, FORMAT_VERSION, ScriptUndoManager } from '@juben/script'
import * as Y from 'yjs'
import { createStore } from 'zustand/vanilla'
import { PausableProvider } from './provider.ts'

export type SaveState = { state: 'saving' } | { state: 'saved'; at: Date } | { state: 'failed'; reason: string }

export interface SessionState {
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

export const isEditable = ({ phase, online, canEdit }: SessionState): boolean => phase === 'ready' && online && canEdit

/** 一份打开的剧本：和主机的连接、保存状态、在线的人、撤销。 */
export class ScriptSession {
  readonly me: Person
  readonly doc = new Y.Doc()
  readonly undo = new ScriptUndoManager(contentOf(this.doc))
  readonly provider: PausableProvider
  readonly store = createStore<SessionState>(() => ({
    phase: 'opening',
    online: false,
    canEdit: false,
    upgrade: 'none',
    title: '',
    defaultTarget: DEFAULT_TARGET_SECONDS,
    save: { state: 'saved', at: new Date() },
    others: [],
  }))
  private readonly socket: HocuspocusProviderWebsocket
  private readonly cleanups: (() => void)[] = []
  private lastHeard = 0
  private dirtyRev = 0
  private savedRev = 0
  private savedAt = new Date()
  private hostVersion = ''

  constructor(scriptId: string, me: Person, onDisconnect: () => void) {
    this.me = me
    const url = new URL(`${paths.collab}?format=${FORMAT_VERSION}`, location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    this.socket = new HocuspocusProviderWebsocket({
      url: url.href,
      // 三个间隔要一起设：最短间隔默认 1 秒，比其他两个大时它会直接放弃重连。
      delay: 500,
      minDelay: 500,
      maxDelay: 3_000,
      messageReconnectTimeout: BEAT_TIMEOUT_MS,
      onMessage: () => (this.lastHeard = Date.now()),
      onDisconnect: () => {
        this.dirtyRev = this.savedRev = 0
        this.refresh()
        onDisconnect()
      },
    })
    this.provider = new PausableProvider({
      websocketProvider: this.socket,
      name: documentName(scriptId),
      document: this.doc,
      // 登录信息在 cookie 里，这里只是协作库要求必填。
      token: 'cookie',
      onSynced: () => this.refresh(),
      onUnsyncedChanges: () => this.refresh(),
      onStateless: ({ payload }) => this.receive(serverMessageSchema.parse(JSON.parse(payload))),
      onAuthenticationFailed: ({ reason }) => {
        this.store.setState({ phase: reason === 'broken' ? 'broken' : 'gone' })
        this.socket.disconnect()
      },
    })
    this.provider.attach()
    this.presence().on('change', () => this.refreshOthers())
    this.setPresence('user', me)

    const timer = setInterval(() => this.refresh(), 1_000)
    this.cleanups.push(() => clearInterval(timer))
    this.listen('offline', () => this.store.setState({ online: false }))
    this.listen('beforeunload', (event) => {
      if (this.provider.hasUnsyncedChanges) event.preventDefault()
    })
  }

  setPresence<K extends keyof Presence>(key: K, value: Presence[K]): void {
    this.presence().setLocalStateField(key, value)
  }

  destroy(): void {
    for (const cleanup of this.cleanups) cleanup()
    this.provider.destroy()
    this.socket.destroy()
    this.undo.destroy()
    this.doc.destroy()
  }

  private presence() {
    return this.provider.awareness!
  }

  private listen<K extends keyof WindowEventMap>(name: K, handler: (event: WindowEventMap[K]) => void): void {
    window.addEventListener(name, handler)
    this.cleanups.push(() => window.removeEventListener(name, handler))
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case 'dirty':
        this.dirtyRev = message.rev
        break
      case 'saved':
        this.savedRev = message.rev
        this.savedAt = new Date(message.at)
        break
      case 'save-failed':
        this.store.setState({ save: { state: 'failed', reason: message.reason } })
        return
      case 'state': {
        const { canEdit, title, defaultTarget } = message
        this.hostVersion = message.version
        this.store.setState({ canEdit, title, defaultTarget, upgrade: upgradeFor(message) })
        break
      }
      case 'gone':
        this.store.setState({ phase: 'gone', canEdit: false })
        break
      case 'beat':
    }
    this.refresh()
  }

  private refresh(): void {
    const { phase, save, upgrade } = this.store.getState()
    const online = navigator.onLine && this.provider.synced && Date.now() - this.lastHeard < BEAT_TIMEOUT_MS
    const settled = !this.provider.hasUnsyncedChanges && this.savedRev >= this.dirtyRev
    if (online && phase === 'opening') this.store.setState({ phase: 'ready' })
    if (online !== this.store.getState().online) this.store.setState({ online })

    // 保存失败的提示一直留到真正存进去为止。
    if (settled) {
      if (save.state !== 'saved' || save.at !== this.savedAt)
        this.store.setState({ save: { state: 'saved', at: this.savedAt } })
    } else if (save.state === 'saved') {
      this.store.setState({ save: { state: 'saving' } })
    }
    if (upgrade === 'reload' && online && settled) {
      sessionStorage.setItem(RELOADED, this.hostVersion)
      location.reload()
    }
  }

  private refreshOthers(): void {
    const others: Presence[] = []
    this.presence()
      .getStates()
      .forEach((state, client) => {
        const presence = presenceSchema.safeParse(state)
        if (client !== this.doc.clientID && presence.success) others.push(presence.data)
      })
    this.store.setState({ others })
  }
}

const RELOADED = 'juben:reloaded-for'

/** 同一个版本只自动刷新一次，免得主机给的页面不对时无限刷新。 */
function upgradeFor({ version, format }: { version: string; format: number }): SessionState['upgrade'] {
  if (version === __APP_VERSION__) return 'none'
  if (format !== FORMAT_VERSION) return 'locked'
  return sessionStorage.getItem(RELOADED) === version ? 'none' : 'reload'
}
```

- [x] **Step 5: 把镜号、合计和谁在写挂到内容块上**

这些都不存进文档，作为属性挂在网页元素上，由样式表显示。

新建 `apps/web/src/script/editor/blocks.ts`：

```ts
import type { Person } from '@juben/contract'
import { buildOutline, formatTotal, toTenths } from '@juben/script'
import type { Outline } from '@juben/script'
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface BlocksState {
  outline: Outline
  defaultTarget: number
  /** 别人正在写的内容块：编号对应到人。 */
  writers: ReadonlyMap<string, Person>
  /** 光标所在的镜。 */
  activeId: string | null
  decorations: DecorationSet
}

/** 传给格的界面用的信息。 */
export interface BlockSpec {
  total?: string
  missing?: number
  target?: string
}
export const specOf = (decorations: readonly Decoration[]): BlockSpec =>
  Object.assign({}, ...decorations.map(({ spec }) => spec as BlockSpec)) as BlockSpec

const key = new PluginKey<BlocksState>('blocks')
export const blocksOf = (state: EditorState): BlocksState => key.getState(state)!

/** 改这里管的状态，例如谁在写。不动文档。 */
export const changeBlocks = (
  tr: Transaction,
  change: Partial<Omit<BlocksState, 'outline' | 'decorations'>>,
): Transaction => tr.setMeta(key, change).setMeta('addToHistory', false)

/** 位置所在的、有编号的最里层内容块。 */
export function blockIdAt($pos: ResolvedPos): string | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const id = $pos.node(depth).attrs.id as string | null | undefined
    if (id) return id
  }
  return null
}

/** 某个编号的内容块在哪。只找最外层的，也就是镜、格和说明文字。 */
export function posOf(doc: PMNode, id: string): number | null {
  let found: number | null = null
  doc.forEach((node, pos) => {
    if (node.attrs.id === id) found = pos
  })
  return found
}

/**
 * 算出镜号、合计、谁在写，作为属性挂在内容块的网页元素上，由样式表显示。
 * 这些都不存进文档。
 */
export function blocksPlugin(): Plugin<BlocksState> {
  return new Plugin<BlocksState>({
    key,
    state: {
      init: (_config, { doc }) =>
        withDecorations(doc, {
          outline: buildOutline(doc, 0),
          defaultTarget: 0,
          writers: new Map(),
          activeId: null,
          decorations: DecorationSet.empty,
        }),
      apply(tr, previous) {
        const change = tr.getMeta(key) as Partial<BlocksState> | undefined
        if (!tr.docChanged && !change) return previous
        const next = { ...previous, ...change }
        if (tr.docChanged || next.defaultTarget !== previous.defaultTarget) {
          next.outline = buildOutline(tr.doc, next.defaultTarget)
        }
        return withDecorations(tr.doc, next)
      },
    },
    props: { decorations: (state) => blocksOf(state).decorations },
  })
}

function withDecorations(doc: PMNode, state: BlocksState): BlocksState {
  const { outline, writers, activeId } = state
  const found: Decoration[] = []
  const mark = (pos: number, node: PMNode, attrs: Record<string, string>, spec?: BlockSpec) =>
    found.push(Decoration.node(pos, pos + node.nodeSize, attrs, spec))

  const shots = new Map(outline.segments.flatMap(({ shots }) => shots).map((shot) => [shot.pos, shot]))
  const segments = new Map(outline.segments.map((segment) => [segment.pos, segment]))
  doc.forEach((node, pos) => {
    const shot = shots.get(pos)
    if (shot) {
      mark(pos, node, { 'data-no': String(shot.no), class: shot.id === activeId ? 'is-active' : '' })
    } else if (node.type.name === 'segment') {
      const { totalTenths, missing, status } = segments.get(pos)!
      const total = formatTotal(totalTenths)
      mark(pos, node, { 'data-status': status }, { total, missing, target: formatTotal(toTenths(state.defaultTarget)) })
    }
  })
  if (writers.size > 0) {
    doc.descendants((node, pos) => {
      const writer = writers.get(String(node.attrs.id))
      if (writer) mark(pos, node, { 'data-writer': `${writer.name}正在写`, style: `--writer: ${writer.color}` })
      return !node.isTextblock
    })
  }
  return { ...state, decorations: DecorationSet.create(doc, found) }
}
```

新建 `apps/web/src/script/editor/dom.ts`：

```ts
/** 编辑器里的镜和格用普通网页元素画，不用 React：几百镜时更快，也不会打断输入法。 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const { data, ...rest } = props
  const element = Object.assign(document.createElement(tag), rest)
  Object.assign(element.dataset, data)
  element.append(...children)
  return element
}
```

新建 `apps/web/src/script/editor/writing.ts`：

```ts
import { WRITING_WINDOW_MS } from '@juben/contract'

/** 自己最近 30 秒内改过哪些内容块。到时间由自己移除，所以不用比对各台电脑的时钟。 */
export class WritingMarks {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly publish: (ids: string[]) => void

  constructor(publish: (ids: string[]) => void) {
    this.publish = publish
  }

  mark(id: string): void {
    const isNew = !this.timers.has(id)
    clearTimeout(this.timers.get(id))
    this.timers.set(
      id,
      setTimeout(() => this.remove(id), WRITING_WINDOW_MS),
    )
    if (isNew) this.publish([...this.timers.keys()])
  }

  private remove(id: string): void {
    this.timers.delete(id)
    this.publish([...this.timers.keys()])
  }

  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }
}
```

- [x] **Step 6: 写拦截和自动识别**

别人正在写的内容块不能删、不能分开、不能换类型，改里面的字不受限制。

新建 `apps/web/src/script/editor/guards.ts`：

```ts
import { newId, WITH_ID } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { blocksOf } from './blocks.ts'
import { SPLIT_META } from './commands.ts'

/** 这次改动是从协作数据来的：别人写的，或者撤销这类直接改数据的操作。 */
export const isFromCollab = (tr: Transaction): boolean =>
  Boolean((tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin)

/** 自己新建的内容块马上有编号，不用等主机补。粘贴、拆分出来的重复编号也在这里换新。 */
export const idsPlugin = (): Plugin =>
  new Plugin({
    appendTransaction(transactions, _before, state) {
      if (!transactions.some((tr) => tr.docChanged && !isFromCollab(tr))) return null
      const tr = state.tr
      const seen = new Set<string>()
      state.doc.descendants((node, pos) => {
        if (!WITH_ID.has(node.type.name)) return
        const id = node.attrs.id as string | null
        if (id && !seen.has(id)) seen.add(id)
        else tr.setNodeAttribute(pos, 'id', newId())
      })
      return tr.docChanged ? tr : null
    },
  })

/**
 * 别人正在写的内容块不能删、不能分开，也不能换成别的类型：那样对方后面打的字会丢。改里面的文字不受限制。
 * 撤销不经过这里，由撤销管理器自己处理。
 */
export const writersPlugin = (onBlocked: (names: string[]) => void): Plugin =>
  new Plugin({
    filterTransaction(tr, state) {
      const { writers } = blocksOf(state)
      if (!tr.docChanged || writers.size === 0 || isFromCollab(tr)) return true
      const split = tr.getMeta(SPLIT_META) as string | undefined
      const lost = typesOf(state.doc, writers)
      for (const [id, type] of typesOf(tr.doc, writers)) if (lost.get(id) === type && id !== split) lost.delete(id)
      if (lost.size === 0) return true
      onBlocked([...new Set([...lost.keys()].map((id) => writers.get(id)!.name))])
      return false
    },
  })

function typesOf(doc: PMNode, wanted: ReadonlyMap<string, unknown>): Map<string, string> {
  const types = new Map<string, string>()
  doc.descendants((node) => {
    const id = node.attrs.id as string | undefined
    if (id && wanted.has(id)) types.set(id, node.type.name)
    return !node.isTextblock
  })
  return types
}
```

新建 `apps/web/src/script/editor/input-rules.ts`：

```ts
import { FIELD_KINDS, KIND_LABELS, matchShotMarker } from '@juben/script'
import { InputRule } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { createShot, shotAround } from './commands.ts'
import type { Layout } from './commands.ts'

const MARKER = /^\s*\d+\s*[（(][^（()）]*[）)]$/
const LABEL = new RegExp(`^(${FIELD_KINDS.map((kind) => KIND_LABELS[kind]).join('|')})[：:]$`)

/** 输入「1（2.5s）」新建一镜，时长填 2.5。数字只是写法，镜号由系统算。 */
export const shotMarkerRule = () =>
  new InputRule({
    find: MARKER,
    handler: ({ state, range, match }) => {
      const marker = matchShotMarker(match[0].trim())
      const { tr, schema } = state
      const $from = tr.doc.resolve(range.from)
      const shot = shotAround($from)
      const isPlain = $from.depth === 1 && $from.parent.type.name === 'paragraph'
      if (!marker || (!shot && !isPlain)) return null

      const block = $from.parent
      const rest = block.cut(range.to - $from.start())
      const visual = schema.nodes.field!.create(
        { kind: 'visual' },
        rest.textContent ? schema.text(rest.textContent) : null,
      )
      const created = createShot(schema, { seconds: marker.seconds, size: marker.size ?? null }, [visual])
      let at: number
      if (shot) {
        // 在镜里输入：标记所在的这一行搬到新的一镜，原来那一镜不留空行。
        at = $from.after(1)
        const alone = shot.children.filter((child) => child.attrs.kind === block.attrs.kind).length === 1
        if (alone) tr.delete(range.from, $from.end())
        else tr.delete($from.before(), $from.after())
        at = tr.mapping.map(at)
        tr.insert(at, created)
      } else {
        at = $from.before()
        tr.replaceWith(at, $from.after(), created)
      }
      tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView()
      return undefined
    },
  })

/** 剧本视图里在镜里另起一行，以「镜头：」这类开头，这一行变成对应的类型。 */
export const kindLabelRule = (layout: () => Layout) =>
  new InputRule({
    find: LABEL,
    handler: ({ state, range, match }) => {
      const $from = state.tr.doc.resolve(range.from)
      if (layout() !== 'script' || $from.parent.type.name !== 'field') return null
      const kind = FIELD_KINDS.find((name) => KIND_LABELS[name] === match[1])!
      state.tr.delete(range.from, range.to).setNodeAttribute($from.before(), 'kind', kind)
      return undefined
    },
  })
```

- [x] **Step 7: 写镜、格和说明文字的样子**

新建 `apps/web/src/script/editor/views.ts`：

```ts
import { formatSeconds, parseSeconds, readShot, SHOT_SIZES } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Decoration, EditorView, NodeView } from '@tiptap/pm/view'
import { specOf } from './blocks.ts'
import { h } from './dom.ts'

const WRITING = 'juben:writing'
/** 在景别、时长这些控件里改了哪一镜。没有这个标记时，按光标位置算。 */
export const writingTarget = (tr: { getMeta(key: string): unknown }) => tr.getMeta(WRITING) as string | undefined

/** 镜和格共同的部分：控件里的操作不交给编辑器，改值时写进文档。 */
abstract class BlockView implements NodeView {
  abstract dom: HTMLElement
  abstract contentDOM: HTMLElement
  protected node: PMNode
  protected readonly view: EditorView
  private readonly getPos: () => number | undefined

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node
    this.view = view
    this.getPos = getPos
  }

  protected abstract render(): void

  protected get id(): string {
    return String(this.node.attrs.id ?? '')
  }

  protected get pos(): number {
    return this.getPos() ?? 0
  }

  update(node: PMNode, _decorations?: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    if (node !== this.node) {
      this.node = node
      this.render()
    }
    return true
  }

  stopEvent(event: Event): boolean {
    return !this.contentDOM.contains(event.target as Node)
  }

  ignoreMutation(mutation: MutationRecord | { type: 'selection'; target: Node }): boolean {
    return !this.contentDOM.contains(mutation.target)
  }

  protected set(name: string, value: unknown): void {
    if (this.node.attrs[name] === value || !this.view.editable) return
    this.view.dispatch(this.view.state.tr.setNodeAttribute(this.pos, name, value).setMeta(WRITING, this.id))
  }

  /** 填秒数的输入框：回车或离开时生效，填错就恢复原来的值，清空表示不填。 */
  protected secondsInput(name: string, label: string): HTMLInputElement {
    const input = h('input', { className: 'seconds-input', inputMode: 'decimal', ariaLabel: label })
    input.addEventListener('blur', () => {
      const text = input.value.trim()
      const value = text ? parseSeconds(text) : null
      if (value !== null || !text) this.set(name, value)
      this.render()
    })
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return
      if (event.key === 'Enter') input.blur()
      if (event.key === 'Escape') {
        this.showSeconds(input, name)
        input.blur()
      }
    })
    return input
  }

  protected showSeconds(input: HTMLInputElement, name: string): void {
    const value = this.node.attrs[name] as number | null
    input.value = value ? formatSeconds(value) : ''
  }

  /** 正在填的输入框不刷新，免得别人一改就把自己打到一半的内容冲掉。 */
  protected refreshSeconds(input: HTMLInputElement, name: string): void {
    if (document.activeElement !== input) this.showSeconds(input, name)
  }
}

export class ShotView extends BlockView {
  readonly dom: HTMLElement
  readonly contentDOM = h('div', { className: 'shot-body' })
  private readonly size = h('select', { className: 'shot-size', ariaLabel: '景别' })
  private readonly seconds = this.secondsInput('seconds', '时长，秒')

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined) {
    super(node, view, getPos)
    this.size.addEventListener('focus', () => this.fillSizes())
    this.size.addEventListener('pointerdown', () => this.fillSizes())
    this.size.addEventListener('change', () => {
      this.set('size', this.size.value || null)
      this.render()
    })

    this.dom = h(
      'section',
      { className: 'shot', data: { shot: '' } },
      h(
        'div',
        { className: 'shot-head', contentEditable: 'false' },
        this.size,
        h('span', { className: 'shot-seconds' }, this.seconds),
      ),
      this.contentDOM,
    )
    this.render()
  }

  protected render(): void {
    const { size } = readShot(this.node)
    // 下拉框平时只放当前这一个选项，几百镜时能少建几千个元素。
    this.size.replaceChildren(h('option', { value: size ?? '', textContent: size ?? '景别' }))
    this.size.classList.toggle('is-blank', size === null)
    this.refreshSeconds(this.seconds, 'seconds')
  }

  private fillSizes(): void {
    if (this.size.options.length > 1) return
    const { size } = readShot(this.node)
    this.size.replaceChildren(
      h('option', { value: '', textContent: '不选' }),
      ...SHOT_SIZES.map((name) => h('option', { value: name, textContent: name })),
    )
    this.size.value = size ?? ''
  }
}

export class SegmentView extends BlockView {
  readonly dom: HTMLElement
  readonly contentDOM = h('div', { className: 'segment-title' })
  private readonly target = this.secondsInput('targetSeconds', '这一格的目标时长，秒')
  private readonly total = h('span', { className: 'segment-total' })
  private readonly missing = h('span', { className: 'segment-missing' })

  constructor(node: PMNode, decorations: readonly Decoration[], view: EditorView, getPos: () => number | undefined) {
    super(node, view, getPos)
    this.dom = h(
      'div',
      { className: 'segment', data: { segment: '' } },
      this.contentDOM,
      h('div', { className: 'segment-tools', contentEditable: 'false' }, this.missing, this.total, this.target, '秒'),
    )
    this.render()
    this.update(node, decorations)
  }

  override update(node: PMNode, decorations: readonly Decoration[]): boolean {
    const { total = '', missing = 0, target = '' } = specOf(decorations)
    this.total.textContent = `合计 ${total} /`
    this.missing.textContent = missing > 0 ? `${missing} 镜没填时长` : ''
    // 没有单独设过时，用浅色显示整份剧本的默认值。
    this.target.placeholder = target
    return super.update(node)
  }

  protected render(): void {
    this.refreshSeconds(this.target, 'targetSeconds')
    this.contentDOM.classList.toggle('is-blank', this.node.content.size === 0)
  }
}
```

- [x] **Step 8: 组装编辑器**

`injectCSS` 关掉了，因为内容安全策略不允许页面自己加样式，需要的几条抄进了 `editor.css`。

新建 `apps/web/src/script/editor/editor.ts`：

```ts
import type { Person } from '@juben/contract'
import { CONTENT_FIELD, createExtensions, Segment, Shot } from '@juben/script'
import type { Outline } from '@juben/script'
import { Editor, Extension } from '@tiptap/core'
import { Collaboration } from '@tiptap/extension-collaboration'
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
import type { Command } from '@tiptap/pm/state'
import { isEditable } from '../session.ts'
import type { ScriptSession } from '../session.ts'
import { blockIdAt, blocksOf, blocksPlugin, changeBlocks, posOf } from './blocks.ts'
import * as commands from './commands.ts'
import { idsPlugin, isFromCollab, writersPlugin } from './guards.ts'
import { kindLabelRule, shotMarkerRule } from './input-rules.ts'
import { SegmentView, ShotView, writingTarget } from './views.ts'
import { WritingMarks } from './writing.ts'

export interface EditorUi {
  /** 别人正在写，操作被拦下。 */
  onBlocked(names: string[]): void
  onOutline(outline: Outline): void
}

/** 剧本编辑器。 */
export class ScriptEditor {
  readonly editor: Editor
  private readonly session: ScriptSession
  private readonly ui: EditorUi
  private readonly writing: WritingMarks
  private readonly cleanups: (() => void)[] = []
  private pointerDown = false

  constructor(mount: HTMLElement, session: ScriptSession, ui: EditorUi) {
    this.session = session
    this.ui = ui
    this.writing = new WritingMarks((ids) => session.setPresence('writing', ids))
    this.editor = new Editor({
      element: mount,
      editable: false,
      injectCSS: false,
      editorProps: {
        attributes: {
          class: 'script-editor',
          spellcheck: 'false',
          'aria-label': '剧本正文',
          'data-layout': 'script',
        },
      },
      extensions: [
        ...createExtensions({
          shot: Shot.extend({
            addNodeView:
              () =>
              ({ node, view, getPos }) =>
                new ShotView(node, view, getPos),
          }),
          segment: Segment.extend({
            addNodeView:
              () =>
              ({ node, decorations, view, getPos }) =>
                new SegmentView(node, decorations, view, getPos),
          }),
        }),
        Collaboration.configure({
          document: session.doc,
          field: CONTENT_FIELD,
          yUndoOptions: { undoManager: session.undo },
        }),
        CollaborationCaret.configure({ provider: session.provider, user: session.me }),
        this.behaviour(),
      ],
    })

    this.editor.on('transaction', ({ transaction, editor }) => {
      if (transaction.docChanged && !isFromCollab(transaction)) {
        const id = writingTarget(transaction) ?? blockIdAt(editor.state.selection.$head)
        if (id) this.writing.mark(id)
      }
      if (transaction.docChanged) ui.onOutline(blocksOf(editor.state).outline)
      this.syncActive()
    })
    this.followSession()
    this.followPointer()
    this.followInputMethod()
  }

  private behaviour(): Extension {
    const run = (command: Command) => () => command(this.editor.state, this.editor.view.dispatch, this.editor.view)
    return Extension.create({
      name: 'juben',
      priority: 1000,
      addKeyboardShortcuts: () => ({
        Enter: run(commands.enter),
        'Shift-Enter': run(commands.splitField),
        'Mod-Enter': run(commands.nextShot),
        Backspace: run(commands.backspace('script')),
        Delete: run(commands.forwardDelete),
      }),
      addInputRules: () => [shotMarkerRule(), kindLabelRule(() => 'script')],
      addProseMirrorPlugins: () => [blocksPlugin(), idsPlugin(), writersPlugin((names) => this.ui.onBlocked(names))],
    })
  }

  /** 能不能写、默认目标时长、谁在写，都跟着会话走。 */
  private followSession(): void {
    const follow = () => {
      const state = this.session.store.getState()
      const editable = isEditable(state)
      if (this.editor.isEditable !== editable) this.editor.setEditable(editable, false)
      const blocks = blocksOf(this.editor.state)
      if (blocks.defaultTarget !== state.defaultTarget) {
        this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { defaultTarget: state.defaultTarget }))
        this.ui.onOutline(blocksOf(this.editor.state).outline)
      }
      const writers = new Map<string, Person>()
      for (const { user, writing } of state.others) {
        // 同一个人开了两个窗口时，不拦自己。
        if (user.id !== this.session.me.id) for (const id of writing) writers.set(id, user)
      }
      if (!sameWriters(writers, blocks.writers)) {
        this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { writers }))
      }
    }
    follow()
    this.cleanups.push(this.session.store.subscribe(follow))
  }

  /** 鼠标按着时先不展开和收起：排版一动，正在点的位置就变了，会误选一大段。 */
  private followPointer(): void {
    const down = () => (this.pointerDown = true)
    const up = () => {
      this.pointerDown = false
      this.syncActive()
    }
    this.editor.view.dom.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    this.cleanups.push(() => window.removeEventListener('pointerup', up))
  }

  /** 拼音选成字之前，先不合并别人的改动。 */
  private followInputMethod(): void {
    const { view } = this.editor
    const { provider } = this.session
    view.dom.addEventListener('compositionstart', () => provider.pause())
    view.dom.addEventListener('compositionend', () => {
      // 选字之后，编辑器还要 20 毫秒才收完尾。这期间又开始拼下一个词，就继续等。
      setTimeout(() => {
        if (!view.composing) provider.resume()
      }, 30)
    })
  }

  private syncActive(): void {
    if (this.pointerDown || this.editor.isDestroyed) return
    const { state, view } = this.editor
    const shot = commands.shotAround(state.selection.$head)
    const activeId = shot ? String(shot.attrs.id) : null
    if (activeId !== blocksOf(state).activeId) view.dispatch(changeBlocks(state.tr, { activeId }))
  }

  /** 把某个内容块滚动到最上面。 */
  reveal(id: string): void {
    const pos = posOf(this.editor.state.doc, id)
    if (pos !== null) (this.editor.view.nodeDOM(pos) as HTMLElement).scrollIntoView({ block: 'start' })
  }

  destroy(): void {
    for (const cleanup of this.cleanups) cleanup()
    this.writing.clear()
    this.editor.destroy()
  }
}

/** 一份打开的剧本：和主机的连接，加上编辑器。 */
export interface Opened {
  session: ScriptSession
  editor: ScriptEditor
}

const sameWriters = (a: ReadonlyMap<string, Person>, b: ReadonlyMap<string, Person>): boolean =>
  a.size === b.size && [...a].every(([id, person]) => b.get(id)?.id === person.id)
```

- [x] **Step 9: 写正文的排版**

新建 `apps/web/src/styles/editor.css`：

```css
/* 剧本视图和分镜表是同一份网页元素，由 data-layout 决定怎么排。 */
.script-editor {
  outline: none;
  position: relative;
  tab-size: 4;
  /* 从这里到 hideselection 是编辑器自带的样式。页面不允许临时插入样式，所以抄在这里。 */
  overflow-wrap: break-word;
  white-space: break-spaces;
  font-variant-ligatures: none;
  /* 编辑器放在句尾的占位图。不设成行内的话，别人的光标停在句尾时会多出一行空白。 */
  & img.ProseMirror-separator {
    display: inline;
    width: 0;
    height: 0;
  }
  &.ProseMirror-hideselection {
    caret-color: transparent;
    & ::selection {
      background: transparent;
    }
  }
  & [hidden] {
    display: none;
  }
}

/* ---------- 说明文字 ---------- */
.script-editor {
  & > :is(p, h1, h2, h3, h4, ul, ol, blockquote, pre, hr, .tableWrapper, table) {
    max-width: 46rem;
    margin-inline: auto;
  }
  & > p {
    margin-block: 0.5em;
    position: relative;
  }
  & :is(h1, h2, h3, h4) {
    font-weight: 600;
    line-height: 1.4;
    margin-block: 1.2em 0.5em;
    position: relative;
  }
  & h1 {
    font-size: 1.6em;
  }
  & h2 {
    font-size: 1.35em;
  }
  & h3 {
    font-size: 1.15em;
  }
  & :is(ul, ol) {
    padding-left: 1.6em;
    margin-block: 0.5em;
  }
  & ul {
    list-style: disc;
  }
  & ol {
    list-style: decimal;
  }
  & blockquote {
    border-left: 3px solid var(--border);
    padding-left: 1em;
    color: var(--muted-foreground);
  }
  & code {
    font-family: ui-monospace, Menlo, Consolas, monospace;
    font-size: 0.9em;
    background: var(--secondary);
    border-radius: 4px;
    padding: 0.1em 0.3em;
  }
  & pre {
    background: var(--secondary);
    border-radius: 8px;
    padding: 0.8em 1em;
    white-space: pre-wrap;
    & code {
      background: none;
      padding: 0;
    }
  }
  & hr {
    border-top: 1px solid var(--border);
    margin-block: 1.5em;
  }
  & a {
    text-decoration: underline;
  }
  & table {
    border-collapse: collapse;
    & :is(td, th) {
      border: 1px solid var(--border);
      padding: 0.4em 0.7em;
      vertical-align: top;
      min-width: 4em;
    }
  }
}

/* ---------- 格 ---------- */
.script-editor .segment {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  position: relative;
  & .segment-title {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    &.is-blank::before {
      content: '这一格的标题，例如：A · 白天 · 室内 · 出门';
      color: var(--muted-foreground);
      font-weight: 400;
      float: left;
      height: 0;
      pointer-events: none;
    }
  }
  & .segment-tools {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--muted-foreground);
    user-select: none;
  }
  & .segment-missing {
    margin-right: 0.5rem;
  }
  &[data-status='missing'] .segment-missing,
  &:is([data-status='mismatch'], [data-status='missing']) .segment-total {
    color: var(--destructive);
  }
}

/* ---------- 镜的控件 ---------- */
.script-editor {
  & .shot-head {
    user-select: none;
  }
  & .seconds-input,
  & .shot-size {
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    height: 28px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: inherit;
    &:hover {
      border-color: var(--input);
    }
    &:focus {
      border-color: var(--primary);
      outline: none;
    }
  }
  & .seconds-input {
    width: 3.2rem;
    padding: 0 0.4rem;
    text-align: right;
  }
  & .shot-size {
    max-width: 100%;
    padding: 0 0.25rem;
    &.is-blank {
      color: var(--muted-foreground);
    }
  }
  & .shot-seconds::after {
    content: ' 秒';
    font-size: 12px;
    color: var(--muted-foreground);
  }
  /* 只读或断线时，会改内容的控件不能点。 */
  &[contenteditable='false'] :is(.seconds-input, .shot-size) {
    pointer-events: none;
  }
}

/* ---------- 剧本视图 ---------- */
.script-editor[data-layout='script'] {
  font-size: 16px;
  line-height: 1.85;
  padding: 2rem 1.5rem 40vh;
  & .segment {
    max-width: 48rem;
    margin: 2.2em auto 0.6em;
    padding-bottom: 0.4em;
    border-bottom: 1px solid var(--border);
    font-size: 1.1em;
  }
  & .shot {
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr);
    max-width: 48rem;
    margin: 0 auto;
    padding: 0.4rem 0.75rem 0.6rem 0;
    border-radius: 10px;
    position: relative;
    &::before {
      content: attr(data-no);
      grid-area: 1 / 1;
      line-height: 28px;
      text-align: center;
      font-size: 14px;
      font-weight: 600;
      color: var(--muted-foreground);
      font-variant-numeric: tabular-nums;
    }
    &.is-active {
      background: var(--panel);
    }
  }
  & .shot-head {
    grid-area: 1 / 2;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    & .shot-size {
      width: 5.5rem;
    }
  }
  & .shot-body {
    grid-area: 2 / 2;
    & p[data-kind] {
      padding-inline: 0.25rem;
      position: relative;
    }
    & p[data-kind]:not([data-kind='visual'])::before {
      color: var(--muted-foreground);
      font-size: 0.85em;
      margin-right: 0.5em;
    }
    & p[data-kind='camera']::before {
      content: '镜头';
    }
    & p[data-kind='sound']::before {
      content: '音效';
    }
    & p[data-kind='dialogue']::before {
      content: '对白';
    }
    & p[data-kind='note']::before {
      content: '备注';
    }
  }
  /* 没写内容的镜头、音效行，只在光标进到这一镜时才显示。 */
  & .shot:not(.is-active) p[data-kind]:not([data-kind='visual']):has(> br:only-child) {
    display: none;
  }
}

/* ---------- 多人 ---------- */
.script-editor {
  & [data-writer] {
    box-shadow: inset 3px 0 0 var(--writer);
  }
  & .shot[data-writer]::after,
  & .segment[data-writer]::after,
  & :is(p, h1, h2, h3, h4)[data-writer]:not([data-kind])::after {
    content: attr(data-writer);
    position: absolute;
    right: 0.5rem;
    top: -0.6rem;
    z-index: 4;
    padding: 0 0.4rem;
    border-radius: 4px;
    background: var(--writer);
    color: #fff;
    font-size: 11px;
    font-weight: 500;
    line-height: 1.6;
    pointer-events: none;
  }
}
.collaboration-carets__caret {
  position: relative;
  margin-inline: -1px;
  border-inline: 1px solid;
  pointer-events: none;
  word-break: normal;
}
.collaboration-carets__label {
  position: absolute;
  bottom: 100%;
  left: -1px;
  padding: 0 0.35rem;
  border-radius: 4px 4px 4px 0;
  color: #fff;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
  user-select: none;
}
```

修改 `apps/web/src/styles/index.css`：

```diff
--- a/apps/web/src/styles/index.css
+++ b/apps/web/src/styles/index.css
@@ -1,6 +1,7 @@
 @import 'tailwindcss';
 @import 'tw-animate-css';
 @import './tokens.css';
+@import './editor.css';
 
 @layer base {
   * {
```

- [x] **Step 10: 写剧本页**

修改 `apps/web/src/lib/format.ts`：

```diff
--- a/apps/web/src/lib/format.ts
+++ b/apps/web/src/lib/format.ts
@@ -2,6 +2,8 @@
 const CLOCK = { hour: '2-digit', minute: '2-digit', hour12: false } as const
 const dateTime = new Intl.DateTimeFormat('zh-CN', { ...DAY, ...CLOCK })
 const date = new Intl.DateTimeFormat('zh-CN', DAY)
+const clock = new Intl.DateTimeFormat('zh-CN', CLOCK)
 
 export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso))
 export const formatDate = (iso: string): string => date.format(new Date(iso))
+export const formatClock = (at: Date): string => clock.format(at)
```

新建 `apps/web/src/script/tools.tsx`：

```tsx
import { Redo02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Outline } from '@juben/script'
import type { Command } from '@tiptap/pm/state'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button.tsx'
import type { ButtonProps } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { headingToSegment, newSegment, toShots, whyNotToShots } from './editor/commands.ts'
import type { Opened } from './editor/editor.ts'

/** 按下按钮时不抢走正文里的光标。 */
const ToolButton = (props: ButtonProps) => (
  <Button size="sm" variant="ghost" onMouseDown={(event) => event.preventDefault()} {...props} />
)

/** 各格的标签，点一下跳过去。 */
export function SegmentTabs({ outline, onOpen }: { outline: Outline; onOpen: (id: string) => void }) {
  return (
    <nav aria-label="格" className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
      {outline.segments.map(({ id, title, shots, status }) => {
        const target = id ?? shots[0]!.id
        return (
          <button
            key={target}
            type="button"
            title={title}
            onClick={() => onOpen(target)}
            className="flex max-w-44 shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] hover:bg-secondary"
          >
            <span className="truncate">{title || '没有标题'}</span>
            {(status === 'mismatch' || status === 'missing') && (
              <span title="合计和目标时长不一致" className="size-1.5 shrink-0 rounded-full bg-destructive" />
            )}
          </button>
        )
      })}
    </nav>
  )
}

export function EditTools({ opened: { editor, session } }: { opened: Opened }) {
  const run = (command: Command, why?: () => string | null) => () => {
    const { state, view } = editor.editor
    if (!command(state, view.dispatch, view)) toast.info(why?.() ?? '光标在这里时用不了')
    view.focus()
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      <ToolButton onClick={run(toShots, () => whyNotToShots(editor.editor.state))}>切成镜头</ToolButton>
      <ToolButton onClick={run(headingToSegment, () => '先把光标放到要当格标题的那一行')}>设为格</ToolButton>
      <ToolButton onClick={run(newSegment)}>新建一格</ToolButton>
      <ToolButton size="icon" aria-label="撤销" onClick={() => session.undo.undo()}>
        <Icon icon={Undo02Icon} />
      </ToolButton>
      <ToolButton size="icon" aria-label="重做" onClick={() => session.undo.redo()}>
        <Icon icon={Redo02Icon} />
      </ToolButton>
    </div>
  )
}
```

新建 `apps/web/src/script/top-bar.tsx`：

```tsx
import { ArrowLeft01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, scriptTitle, targetSeconds } from '@juben/contract'
import { formatSeconds, parseSeconds } from '@juben/script'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'wouter'
import { z } from 'zod'
import { useStore } from 'zustand'
import { askText } from '@/components/ask.tsx'
import { Avatar } from '@/components/avatar.tsx'
import { UserMenu } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatClock } from '@/lib/format.ts'
import type { Opened } from './editor/editor.ts'
import { isEditable } from './session.ts'

/** 输入「12」「12.5 秒」都行。 */
const targetText = z
  .string()
  .refine((text) => targetSeconds.safeParse(parseSeconds(text)).success, '请填 0.1 到 600 之间的秒数')

interface TopBarProps {
  scriptId: string
  opened: Opened
}

export function TopBar({ scriptId, opened }: TopBarProps) {
  const state = useStore(opened.session.store)
  const { title, defaultTarget } = state
  const script = useQuery({
    queryKey: ['script', scriptId],
    queryFn: () => call(api.script, { params: { id: scriptId } }),
  })
  const { run } = useAction()
  const update = (body: { title?: string; defaultTarget?: number }) =>
    run(() => call(api.updateScript, { params: { id: scriptId }, body }))

  const rename = async () => {
    const next = await askText({
      title: '改剧本名',
      text: { label: '剧本名', initial: title, schema: scriptTitle },
      action: '保存',
    })
    if (next) update({ title: next })
  }
  const retarget = async () => {
    const next = await askText({
      title: '每格默认目标时长',
      description: '没有单独设过目标时长的格都用这个值。',
      text: { label: '秒', initial: formatSeconds(defaultTarget), schema: targetText },
      action: '保存',
    })
    if (next) update({ defaultTarget: parseSeconds(next)! })
  }

  return (
    <header className="flex h-13 shrink-0 items-center gap-3 border-b bg-panel px-3">
      <Button asChild variant="ghost" size="icon">
        <Link href={script.data ? `/projects/${script.data.projectId}` : '/'} aria-label="回到剧本列表">
          <Icon icon={ArrowLeft01Icon} />
        </Link>
      </Button>
      <h1 className="max-w-72 truncate font-semibold" title={title}>
        {title}
      </h1>
      <div className="ml-auto flex items-center gap-2">
        <SaveStatus opened={opened} />
        <People opened={opened} />
        {isEditable(state) && (
          <Menu
            trigger={
              <Button variant="ghost" size="icon" aria-label="剧本设置">
                <Icon icon={MoreHorizontalIcon} />
              </Button>
            }
          >
            <MenuItem onSelect={rename}>改剧本名</MenuItem>
            <MenuItem onSelect={retarget}>每格默认 {formatSeconds(defaultTarget)} 秒…</MenuItem>
          </Menu>
        )}
        <UserMenu />
      </div>
    </header>
  )
}

function SaveStatus({ opened }: { opened: Opened }) {
  const { phase, online, save } = useStore(opened.session.store)
  const text =
    phase === 'opening'
      ? '正在打开…'
      : !online
        ? '和主机断开了'
        : save.state === 'saved'
          ? `已保存 ${formatClock(save.at)}`
          : save.state === 'saving'
            ? '保存中'
            : '保存失败'
  const isBad = phase !== 'opening' && (!online || save.state === 'failed')
  return (
    <span
      role="status"
      className={cn(
        'mr-1 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums',
        isBad && 'text-destructive',
      )}
    >
      {text}
    </span>
  )
}

/** 其他正开着这份剧本的人，同一个人开几个窗口只显示一次。 */
function People({ opened }: { opened: Opened }) {
  const others = useStore(opened.session.store, (state) => state.others)
  const people = new Map(others.map(({ user }) => [user.id, user]))
  people.delete(opened.session.me.id)
  return (
    <div
      className="flex -space-x-1.5"
      aria-label={people.size > 0 ? `在线：${[...people.values()].map(({ name }) => name).join('、')}` : undefined}
    >
      {[...people.values()].map((person) => (
        <Avatar key={person.id} person={person} />
      ))}
    </div>
  )
}
```

新建 `apps/web/src/script/page.tsx`：

```tsx
import { formatTotal } from '@juben/script'
import type { Outline } from '@juben/script'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { useStore } from 'zustand'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import { queryClient } from '@/lib/api.ts'
import { useSignedIn } from '@/lib/me.ts'
import { ScriptEditor } from './editor/editor.ts'
import type { Opened } from './editor/editor.ts'
import { isEditable, ScriptSession } from './session.ts'
import { EditTools, SegmentTabs } from './tools.tsx'
import { TopBar } from './top-bar.tsx'

const EMPTY: Outline = { segments: [], segmentCount: 0, shotCount: 0, totalTenths: 0 }

export function ScriptPage({ scriptId }: { scriptId: string }) {
  const { id, name, color } = useSignedIn().user
  const mount = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [outline, setOutline] = useState(EMPTY)

  useEffect(() => {
    // 断线可能是因为这台电脑被退出了，顺便核对一次身份。
    const session = new ScriptSession(scriptId, { id, name, color }, () =>
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    )
    const editor = new ScriptEditor(mount.current!, session, {
      onOutline: setOutline,
      onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
    })
    setOpened({ session, editor })
    return () => {
      setOpened(null)
      editor.destroy()
      session.destroy()
    }
  }, [scriptId, id, name, color])

  return (
    <div className="relative flex h-full flex-col">
      {opened ? (
        <Chrome opened={opened} scriptId={scriptId} outline={outline} />
      ) : (
        <div className="h-24 border-b bg-panel" />
      )}
      <div ref={mount} className="min-h-0 flex-1 overflow-auto" />
      <footer className="flex h-8 shrink-0 items-center border-t bg-panel px-4 text-[13px] text-muted-foreground tabular-nums">
        {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
      </footer>
      {opened && <Unavailable opened={opened} />}
    </div>
  )
}

/** 剧本被删除或读不出来时，盖住整个页面。 */
function Unavailable({ opened }: { opened: Opened }) {
  const phase = useStore(opened.session.store, (state) => state.phase)
  if (phase !== 'gone' && phase !== 'broken') return null
  return (
    <div className="absolute inset-0 z-30 bg-background">
      <Notice title={phase === 'gone' ? '这份剧本不在了' : '这份剧本读取失败'}>
        <p className="text-muted-foreground">
          {phase === 'gone' ? '可能刚被删到回收站，编辑可以在回收站里恢复它。' : '其他剧本不受影响，请告诉管理员。'}
        </p>
        <Button asChild variant="primary">
          <Link href="/">回到项目</Link>
        </Button>
      </Notice>
    </div>
  )
}

interface ChromeProps {
  opened: Opened
  scriptId: string
  outline: Outline
}

/** 正文上面的几行：顶栏、提示、格标签和工具。 */
function Chrome({ opened, scriptId, outline }: ChromeProps) {
  const state = useStore(opened.session.store)
  const canEdit = isEditable(state)
  return (
    <>
      <TopBar scriptId={scriptId} opened={opened} />
      <Banner opened={opened} />
      <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
        <SegmentTabs outline={outline} onOpen={(blockId) => opened.editor.reveal(blockId)} />
        {canEdit && <EditTools opened={opened} />}
        {state.phase === 'ready' && !state.canEdit && <span className="text-[13px] text-muted-foreground">只读</span>}
      </div>
    </>
  )
}

function Banner({ opened }: { opened: Opened }) {
  const { phase, online, upgrade, save } = useStore(opened.session.store)
  const message =
    upgrade === 'locked'
      ? '应用升级了，这个页面现在只能看。有没送到的内容请先复制，再刷新页面。'
      : phase === 'ready' && !online
        ? '和主机断开了，正在重连。写过的内容都还在，连上后会自动合并。'
        : save.state === 'failed'
          ? `主机保存失败：${save.reason}。内容还在，主机正在重试，请先别关窗口。`
          : null
  if (!message) return null
  return (
    <p role="alert" className="flex shrink-0 items-center gap-3 border-b bg-warning/15 px-4 py-2 text-[13px]">
      {message}
      {upgrade === 'locked' && (
        <Button size="sm" onClick={() => location.reload()}>
          刷新
        </Button>
      )}
    </p>
  )
}
```

修改 `apps/web/src/app.tsx`：

```diff
--- a/apps/web/src/app.tsx
+++ b/apps/web/src/app.tsx
@@ -12,6 +12,7 @@
 import { ProjectsPage } from './pages/projects.tsx'
 import { ScriptsPage } from './pages/scripts.tsx'
 import { TrashPage } from './pages/trash.tsx'
+import { ScriptPage } from './script/page.tsx'
 
 export function App() {
   const theme = usePreferences((state) => state.theme)
@@ -41,6 +42,7 @@
         <Switch>
           <Route path="/" component={ProjectsPage} />
           <Route path="/projects/:id">{({ id }) => <ScriptsPage key={id} projectId={id} />}</Route>
+          <Route path="/scripts/:id">{({ id }) => <ScriptPage key={id} scriptId={id} />}</Route>
           {role === 'admin' && <Route path="/members" component={MembersPage} />}
           {role !== 'viewer' && <Route path="/trash" component={TrashPage} />}
           <Route>
```

- [x] **Step 11: 运行，确认通过**

运行：

```bash
pnpm build && pnpm --filter @juben/web exec playwright test writing.spec together.spec
```

预期：通过，显示 `12 passed`。

- [x] **Step 12: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && pnpm e2e && git add -A && git commit -m "feat(web): 打开剧本，几个人一起写"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
