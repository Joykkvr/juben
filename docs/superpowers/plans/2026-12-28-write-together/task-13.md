# Task 13: 编辑命令

> 第 13 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 13 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 回车、退格、切成镜头、换单元格这些规则都写成不依赖界面的函数，每条都有测试。下一个任务把它们接到编辑器上。

**怎么验证：** `pnpm test`，新增 16 条。

**Files:**

- Create: `apps/web/src/script/editor/commands.ts` — 编辑命令：回车、退格、切镜、换单元格，不依赖界面
- Test: `apps/web/test/commands.test.ts` — 编辑命令

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/script/src/kinds.ts
const DEFAULT_KINDS: readonly FieldKind[]
const FIELD_KINDS: readonly ['visual', 'camera', 'sound', 'dialogue', 'note']
function toKind(value: unknown): FieldKind
type FieldKind = (typeof FIELD_KINDS)[number]

// packages/script/src/nodes.ts
const scriptSchema: Schema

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
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// apps/web/src/script/editor/commands.ts
type Layout = 'script' | 'table'
const shotAround: ($pos: ResolvedPos) => PMNode | null
function createShot(schema: Schema, attrs: Record<string, unknown> = {}, fields: PMNode[] = []): PMNode
function toFields(schema: Schema, content: Fragment, kind: FieldKind): PMNode[]
function whyNotToShots(state: EditorState): string | null
const toShots: (state, dispatch) => boolean
const SPLIT_META = 'juben:split'
const headingToSegment: (state, dispatch) => boolean
const newSegment: (state, dispatch) => true
function moveCell(
  state: EditorState,
  kinds: readonly FieldKind[],
  direction: 1 | -1,
): { tr: Transaction } | CellTarget | null
function neighbourShot(doc: PMNode, index: number, direction: 1 | -1): number | null
function focusKind(state: EditorState, shotPos: number, kind: FieldKind): Transaction
interface CellTarget {
  /** head 是景别和时长，不在编辑器正文里，由镜的界面处理。 */
  head?: { shotPos: number; control: 'size' | 'seconds' }
}
```

---

- [x] **Step 1: 写测试**

新建 `apps/web/test/commands.test.ts`：

```ts
import { buildOutline, scriptSchema } from '@juben/script'
import type { FieldKind } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import type { Command, Transaction } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import {
  backspace,
  enter,
  forwardDelete,
  headingToSegment,
  moveCell,
  newSegment,
  nextShot,
  toShots,
  whyNotToShots,
} from '../src/script/editor/commands.ts'

const { nodes } = scriptSchema
const words = (value: string) => (value ? [scriptSchema.text(value)] : [])
const p = (value: string) => nodes.paragraph!.create({ id: `p-${value}` }, words(value))
const seg = (value: string) => nodes.segment!.create({ id: value }, words(value))
const field = (kind: FieldKind, value: string) => nodes.field!.create({ kind }, words(value))
const shot = (id: string, ...content: PMNode[]) => nodes.shot!.create({ id, seconds: 2, size: '特写' }, content)

/** 用 | 标出光标，用两个 | 标出选区。 */
function open(...content: PMNode[]): EditorState {
  const doc = nodes.doc!.create(null, content)
  const marks: number[] = []
  doc.descendants((node, pos) => {
    if (node.isText) for (let i = 0; i < node.text!.length; i++) if (node.text![i] === '|') marks.push(pos + i)
  })
  let state = EditorState.create({ doc })
  const tr = state.tr
  for (const mark of marks.toReversed()) tr.delete(mark, mark + 1)
  const [from, to] = marks.map((mark, i) => mark - i)
  state = state.apply(tr)
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from!, to ?? from)))
}

function run(state: EditorState, command: Command): EditorState {
  let next: Transaction | null = null
  expect(command(state, (tr) => (next = tr))).toBe(true)
  const applied = next ? state.apply(next) : state
  applied.doc.check()
  return applied
}

const SHORT = { visual: '画', camera: '镜', sound: '音', dialogue: '白', note: '注' }
/** 把文档写成好读的样子，光标处标 |。 */
function show({ doc, selection }: EditorState): string[] {
  const at = (node: PMNode, pos: number) => {
    const inside = selection.from - pos - 1
    const text = node.textContent
    return inside >= 0 && inside <= node.content.size ? `${text.slice(0, inside)}|${text.slice(inside)}` : text
  }
  const lines: string[] = []
  doc.forEach((node, pos) => {
    if (node.type.name !== 'shot') return lines.push(`${node.type.name}:${at(node, pos)}`)
    const parts: string[] = []
    node.forEach((child, offset) =>
      parts.push(`${SHORT[child.attrs.kind as FieldKind]}(${at(child, pos + 1 + offset)})`),
    )
    return lines.push(`${node.attrs.id ?? '新'} ${node.attrs.size ?? ''}${node.attrs.seconds ?? ''} ${parts.join('')}`)
  })
  return lines
}

describe('回车', () => {
  it('在同一类里另起一段', () => {
    const state = open(shot('a', field('camera', '推近|停住')))
    expect(show(run(state, enter))).toEqual(['a 特写2 镜(推近)镜(|停住)'])
  })

  it('在空段上再按一次新建下一镜，多出来的空段去掉', () => {
    const state = open(shot('a', field('visual', '门开了|'), field('camera', '')), p('后面'))
    const twice = run(run(state, enter), enter)
    expect(show(twice)).toEqual(['a 特写2 画(门开了)镜()', '新  画(|)镜()音()', 'paragraph:后面'])
  })

  it('格标题上回车，在下面新建一镜', () => {
    expect(show(run(open(seg('A · 出门|')), enter))).toEqual(['segment:A · 出门', '新  画(|)镜()音()'])
  })

  it('普通段落里不插手，Ctrl 加回车随时新建一镜', () => {
    const state = open(p('一段|话'), p('后面'))
    expect(enter(state)).toBe(false)
    expect(show(run(state, nextShot))).toEqual(['paragraph:一段话', '新  画(|)镜()音()', 'paragraph:后面'])
  })
})

describe('退格和向前删除', () => {
  const two = () => shot('a', field('visual', '一'), field('camera', '推'), field('visual', '|二'))

  it('和同一类的上一段合并，中间隔着别的类也一样', () => {
    expect(show(run(open(two()), backspace('table')))).toEqual(['a 特写2 画(一|二)镜(推)'])
    const state = open(shot('a', field('visual', '一|'), field('camera', '推'), field('visual', '二')))
    expect(show(run(state, forwardDelete))).toEqual(['a 特写2 画(一|二)镜(推)'])
  })

  it('上一段是别的类：剧本视图里先变成那一类，分镜表里不跨列', () => {
    const state = open(shot('a', field('visual', '一'), field('camera', '|推')))
    expect(show(run(state, backspace('script')))).toEqual(['a 特写2 画(一)画(|推)'])
    expect(show(run(state, backspace('table')))).toEqual(['a 特写2 画(一)镜(|推)'])
  })

  it('整镜都空才删掉这一镜，有内容时不动', () => {
    const blank = open(p('前面'), shot('a', field('visual', '|'), field('camera', '')))
    expect(show(run(blank, backspace('table')))).toEqual(['paragraph:前面|'])
    const filled = open(p('前面'), shot('a', field('visual', '|'), field('camera', '推')))
    expect(show(run(filled, backspace('table')))).toEqual(['paragraph:前面', 'a 特写2 画(|)镜(推)'])
  })

  it('有字的格标题开头退格不动，空标题才删掉', () => {
    expect(show(run(open(p('前'), seg('|A')), backspace('script')))).toEqual(['paragraph:前', 'segment:|A'])
    expect(show(run(open(p('前'), seg('|')), backspace('script')))).toEqual(['paragraph:前|'])
  })
})

describe('切成镜头', () => {
  it('光标所在的段落变成一镜，沿用段落编号', () => {
    expect(show(run(open(p('门|开了')), toShots))).toEqual(['p-门|开了  画(|门开了)镜()音()'])
  })

  it('选中多段，每段一镜；空段和没选到文字的段落不动', () => {
    const state = open(p('一|段'), p(''), p('二段'), p('|三段'))
    expect(show(run(state, toShots)).map((line) => line.replace(/^p-\S+/, 'p'))).toEqual([
      'p  画(|一段)镜()音()',
      'paragraph:',
      'p  画(二段)镜()音()',
      'paragraph:三段',
    ])
  })

  it('从画面中间分成两镜：前一镜保留编号、时长、景别和其他文字，后一镜只拿走后半段画面', () => {
    const state = open(
      shot('a', field('visual', '门开了。|他走出来。'), field('camera', '推近'), field('visual', '天黑了。')),
    )
    const after = run(state, toShots)
    expect(show(after)).toEqual(['a 特写2 画(门开了。)镜(推近)', '新  画(|他走出来。)画(天黑了。)镜()音()'])
    expect(buildOutline(after.doc, 15).shotCount).toBe(2)
  })

  it('不能切的时候说明原因', () => {
    expect(whyNotToShots(open(shot('a', field('camera', '推|近'))))).toContain('画面文字中间')
    expect(whyNotToShots(open(seg('A|')))).toContain('先选中')
  })
})

describe('格', () => {
  it('标题设为格', () => {
    const heading = nodes.heading!.create({ level: 2, id: 'h' }, words('B · 回|家'))
    expect(show(run(open(heading), headingToSegment))).toEqual(['segment:B · 回|家'])
  })

  it('新建一格放在当前这一格的后面', () => {
    const state = open(
      seg('A'),
      shot('a', field('visual', '一|')),
      p('说明'),
      seg('B'),
      shot('b', field('visual', '二')),
    )
    expect(show(run(state, newSegment)).slice(2, 5)).toEqual(['paragraph:说明', 'segment:|', '新  画()镜()音()'])
  })
})

describe('Tab 换单元格', () => {
  const kinds: FieldKind[] = ['visual', 'camera', 'sound', 'note']
  const pair = (text: string) =>
    open(shot('a', field('visual', text), field('note', '注')), p('说明'), shot('b', field('visual', '二')))

  it('到下一列，没有那一类就现建一段，跳过隐藏的列', () => {
    let state = pair('一|')
    const step = (direction: 1 | -1) => {
      const result = moveCell(state, kinds, direction)
      expect(result).toHaveProperty('tr')
      state = state.apply((result as { tr: Transaction }).tr)
    }
    step(1)
    expect(show(state)[0]).toBe('a 特写2 画(一)镜(|)注(注)')
    step(1)
    step(1)
    expect(show(state)[0]).toBe('a 特写2 画(一)镜()音()注(注|)')
    step(-1)
    expect(show(state)[0]).toBe('a 特写2 画(一)镜()音(|)注(注)')
  })

  it('最后一列往后到下一镜的景别，第一列往前到时长', () => {
    const last = open(shot('a', field('note', '注|')), p('说明'), shot('b', field('visual', '二')))
    expect(moveCell(last, kinds, 1)).toEqual({ head: { shotPos: 9, control: 'size' } })
    expect(moveCell(pair('一|'), kinds, -1)).toEqual({ head: { shotPos: 0, control: 'seconds' } })
    expect(moveCell(open(shot('a', field('note', '注|'))), kinds, 1)).toEqual({})
    expect(moveCell(open(p('普通|段落')), kinds, 1)).toBeNull()
  })
})
```

- [x] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run apps/web/test/commands.test.ts
```

预期：失败，提示 `Cannot find module '../src/script/editor/commands.ts'`。

- [x] **Step 3: 写编辑命令**

「切成两镜」的改动带一个标记，值是被分开的那一镜的编号。下一个任务靠它拦下「别人正在写时切镜」。

新建 `apps/web/src/script/editor/commands.ts`：

```ts
import { DEFAULT_KINDS, FIELD_KINDS, toKind } from '@juben/script'
import type { FieldKind } from '@juben/script'
import { Fragment } from '@tiptap/pm/model'
import type { Node as PMNode, ResolvedPos, Schema } from '@tiptap/pm/model'
import { Selection, TextSelection } from '@tiptap/pm/state'
import type { Command, EditorState, Transaction } from '@tiptap/pm/state'

export type Layout = 'script' | 'table'

const isField = (node: PMNode | null | undefined): node is PMNode => node?.type.name === 'field'
const isShot = (node: PMNode | null | undefined): node is PMNode => node?.type.name === 'shot'
const kindOf = (field: PMNode): FieldKind => toKind(field.attrs.kind)

/** 光标所在的镜。镜总在最外层，所以只看第一层。 */
export const shotAround = ($pos: ResolvedPos): PMNode | null =>
  $pos.depth >= 1 && isShot($pos.node(1)) ? $pos.node(1) : null

/** 光标所在内容块的后面。全选时没有「所在的块」，算最后。 */
const afterBlock = ($pos: ResolvedPos): number => ($pos.depth === 0 ? $pos.doc.content.size : $pos.after(1))

/** 新的一镜。fields 里没有的几类补上空的，保证能直接写。 */
export function createShot(schema: Schema, attrs: Record<string, unknown> = {}, fields: PMNode[] = []): PMNode {
  const { shot, field } = schema.nodes as Record<string, NonNullable<Schema['nodes'][string]>>
  const missing = DEFAULT_KINDS.filter((kind) => !fields.some((node) => kindOf(node) === kind))
  return shot!.create(attrs, [...fields, ...missing.map((kind) => field!.create({ kind }))])
}

/** 把一行内容变成镜里的几段文字：换行处分段，只留加粗和斜体。 */
export function toFields(schema: Schema, content: Fragment, kind: FieldKind): PMNode[] {
  const field = schema.nodes.field!
  const lines: PMNode[][] = [[]]
  content.forEach((node) => {
    if (node.type.name === 'hardBreak') lines.push([])
    else if (node.isText) lines.at(-1)!.push(node.mark(node.marks.filter((mark) => field.allowsMarkType(mark.type))))
  })
  return lines.map((line) => field.create({ kind }, line))
}

/** 插入一镜，光标放到它的画面里。 */
function insertShot(tr: Transaction, pos: number, shot: PMNode): Transaction {
  tr.insert(pos, shot)
  return tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView()
}

/** 在光标所在的内容块后面新建一镜。镜里多出来的空段落顺手去掉。 */
export const nextShot: Command = (state, dispatch) => {
  const { $to } = state.selection
  const tr = state.tr
  const shot = shotAround($to)
  const field = $to.parent
  if (shot && isField(field) && field.content.size === 0 && sameKind(shot, field).length > 1) {
    tr.delete($to.before(), $to.after())
  }
  dispatch?.(insertShot(tr, tr.mapping.map(afterBlock($to)), createShot(state.schema)))
  return true
}

const sameKind = (shot: PMNode, field: PMNode): PMNode[] =>
  shot.children.filter((child) => isField(child) && kindOf(child) === kindOf(field))

/** 回车：在同一类里另起一段；在空段上再按一次，新建下一镜。格标题上回车，在下面新建一镜。 */
export const enter: Command = (state, dispatch) => {
  const { $from, $to, empty } = state.selection
  if ($from.parent.type.name === 'segment' && $from.sameParent($to)) return nextShot(state, dispatch)
  if (empty && isField($from.parent) && $from.parent.content.size === 0) return nextShot(state, dispatch)
  return splitField(state, dispatch)
}

/** 不管是不是空段，都在同一类里另起一段。 */
export const splitField: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  if (!isField($from.parent) || !$from.sameParent($to)) return false
  const { attrs, type } = $from.parent
  const tr = state.tr.deleteSelection()
  dispatch?.(tr.split(tr.selection.from, 1, [{ type, attrs }]).scrollIntoView())
  return true
}

const isBlank = (shot: PMNode): boolean => shot.textContent === '' && shot.children.every(isField)

/** 光标在一段文字的开头时，退格怎么处理。 */
export const backspace =
  (layout: Layout): Command =>
  (state, dispatch) => {
    const { $from, empty } = state.selection
    if (!empty || $from.parentOffset > 0) return false
    if ($from.parent.type.name === 'segment') return $from.parent.content.size > 0 || removeBlock(state, dispatch)

    const shot = shotAround($from)
    if (!shot || !isField($from.parent)) return false
    if (isBlank(shot)) return removeBlock(state, dispatch)
    const index = $from.index(1)
    const kind = kindOf($from.parent)
    const earlier = shot.children.slice(0, index)

    const target = earlier.findLastIndex((child) => isField(child) && kindOf(child) === kind)
    if (target >= 0) return joinFields(state, dispatch, target, index)
    const previous = earlier.at(-1)
    // 剧本视图里像普通文字一样往上并：先变成上一段的类型。分镜表里各列分开，不跨列。
    if (layout === 'script' && isField(previous)) {
      dispatch?.(state.tr.setNodeAttribute($from.before(), 'kind', kindOf(previous)))
    }
    return true
  }

/** 光标在一段文字的末尾时，向前删除只和同一类的下一段合并。 */
export const forwardDelete: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || !isField($from.parent) || $from.parentOffset < $from.parent.content.size) return false
  const shot = shotAround($from)
  if (!shot) return false
  const index = $from.index(1)
  const kind = kindOf($from.parent)
  const next = shot.children.findIndex((child, i) => i > index && isField(child) && kindOf(child) === kind)
  return next < 0 || joinFields(state, dispatch, index, next)
}

/** 把第 from 段接到第 to 段后面，光标停在接缝处。 */
function joinFields(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, to: number, from: number) {
  const { $from } = state.selection
  const shot = $from.node(1)
  const start = $from.start(1)
  const offsetOf = (index: number) => shot.children.slice(0, index).reduce((sum, child) => sum + child.nodeSize, start)
  const [source, seam] = [shot.child(from), offsetOf(to + 1) - 1]
  const tr = state.tr.delete(offsetOf(from), offsetOf(from + 1)).insert(seam, source.content)
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, seam)).scrollIntoView())
  return true
}

function removeBlock(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from } = state.selection
  if (state.doc.childCount === 1) return true
  const tr = state.tr.delete($from.before(1), $from.after(1))
  dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve(Math.max(0, $from.before(1) - 1)), -1)).scrollIntoView())
  return true
}

/** 不能切的原因；能切时返回 null。 */
export function whyNotToShots(state: EditorState): string | null {
  const { $from, empty } = state.selection
  if (shotAround($from) && empty) {
    return isField($from.parent) && kindOf($from.parent) === 'visual' ? null : '把光标放到画面文字中间，再切成两镜'
  }
  return selectedParagraphs(state).length > 0 ? null : '先选中要切的段落，或把光标放到段落里'
}

function selectedParagraphs(state: EditorState): { node: PMNode; pos: number }[] {
  const { from, to, empty } = state.selection
  const found: { node: PMNode; pos: number }[] = []
  state.doc.forEach((node, pos) => {
    // 选到下一段开头但没选中文字的，不算选中那一段。
    const touched = empty ? pos <= from && from < pos + node.nodeSize : pos + node.nodeSize - 1 > from && pos + 1 < to
    if (touched && node.type.name === 'paragraph' && node.textContent.trim()) found.push({ node, pos })
  })
  return found
}

/**
 * 切成镜头：选中的每段普通文字变成一镜，文字放进画面；
 * 光标在画面文字中间时，从光标处分成两镜，后一镜只拿走后半段画面文字。
 */
export const toShots: Command = (state, dispatch) => {
  if (whyNotToShots(state) !== null) return false
  const { $from, empty } = state.selection
  const tr = state.tr
  if (shotAround($from) && empty) {
    dispatch?.(splitShot(state, tr))
    return true
  }
  const paragraphs = selectedParagraphs(state)
  for (const { node, pos } of paragraphs.toReversed()) {
    // 沿用段落的编号，以后挂在这一段上的评论会跟到新的镜上。
    const shot = createShot(state.schema, { id: node.attrs.id }, toFields(state.schema, node.content, 'visual'))
    tr.replaceWith(pos, pos + node.nodeSize, shot)
  }
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, paragraphs[0]!.pos + 2)).scrollIntoView())
  return true
}

/** 标在「分成两镜」的改动上，值是被分开的那一镜的编号。别人正在写时要拦下。 */
export const SPLIT_META = 'juben:split'

function splitShot(state: EditorState, tr: Transaction): Transaction {
  const { $from } = state.selection
  const shot = $from.node(1)
  tr.setMeta(SPLIT_META, shot.attrs.id)
  const tail = [$from.parent.cut($from.parentOffset)]
  const ranges: [number, number][] = []
  shot.forEach((child, offset, index) => {
    if (index <= $from.index(1) || !isField(child) || kindOf(child) !== 'visual') return
    tail.push(child)
    ranges.push([$from.start(1) + offset, $from.start(1) + offset + child.nodeSize])
  })
  const after = $from.after(1)
  for (const [from, to] of ranges.reverse()) tr.delete(from, to)
  tr.delete($from.pos, $from.end())
  return insertShot(tr, tr.mapping.map(after), createShot(state.schema, {}, tail))
}

/** 标题或普通段落设为格。 */
export const headingToSegment: Command = (state, dispatch) => {
  const { $from } = state.selection
  const node = $from.depth === 1 ? $from.parent : null
  if (!node || !['heading', 'paragraph'].includes(node.type.name)) return false
  const { segment } = state.schema.nodes
  const title = node.textContent ? [state.schema.text(node.textContent)] : []
  const tr = state.tr.replaceWith(
    $from.before(1),
    $from.after(1),
    segment!.create({ id: node.attrs.id as string | null }, title),
  )
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, $from.pos)))
  return true
}

/** 新建一格，带一镜。放在光标所在那一格的末尾，没有格就放到最后。 */
export const newSegment: Command = (state, dispatch) => {
  const { doc, schema } = state
  const current = state.selection.$from.index(0)
  let pos = doc.content.size
  let seen = false
  doc.forEach((node, offset, index) => {
    if (index > current && node.type.name === 'segment' && !seen) {
      pos = offset
      seen = true
    }
  })
  const tr = state.tr.insert(pos, [schema.nodes.segment!.create(), createShot(schema)])
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView())
  return true
}

export interface CellTarget {
  /** head 是景别和时长，不在编辑器正文里，由镜的界面处理。 */
  head?: { shotPos: number; control: 'size' | 'seconds' }
}

/** Tab 换单元格。顺序：景别 → 时长 → 各类文字 → 下一镜。没有那一类文字时现建一段。 */
export function moveCell(
  state: EditorState,
  kinds: readonly FieldKind[],
  direction: 1 | -1,
): { tr: Transaction } | CellTarget | null {
  const { $head } = state.selection
  const shot = shotAround($head)
  if (!shot || !isField($head.parent)) return null
  const here = kinds.indexOf(kindOf($head.parent))
  const wanted = kinds[here + direction]
  if (here >= 0 && wanted) return { tr: focusKind(state, $head.before(1), wanted) }
  if (direction === -1) return { head: { shotPos: $head.before(1), control: 'seconds' } }
  const next = neighbourShot(state.doc, $head.index(0), 1)
  return next === null ? {} : { head: { shotPos: next, control: 'size' } }
}

export function neighbourShot(doc: PMNode, index: number, direction: 1 | -1): number | null {
  for (let i = index + direction, pos = 0; i >= 0 && i < doc.childCount; i += direction) {
    if (!isShot(doc.child(i))) continue
    for (let j = 0; j < i; j++) pos += doc.child(j).nodeSize
    return pos
  }
  return null
}

/** 光标放到某一镜的某类文字末尾，没有就新建一段空的。 */
export function focusKind(state: EditorState, shotPos: number, kind: FieldKind): Transaction {
  const shot = state.doc.nodeAt(shotPos)!
  const tr = state.tr
  let end: number | null = null
  let insertAt = shotPos + 1
  const rank = FIELD_KINDS.indexOf(kind)
  shot.forEach((child, offset) => {
    if (!isField(child)) return
    const after = shotPos + 1 + offset + child.nodeSize
    if (kindOf(child) === kind) end = after - 1
    if (FIELD_KINDS.indexOf(kindOf(child)) <= rank) insertAt = after
  })
  if (end === null) {
    tr.insert(insertAt, state.schema.nodes.field!.create({ kind }))
    end = insertAt + 1
  }
  return tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView()
}
```

- [x] **Step 4: 运行，确认通过**

运行：

```bash
pnpm vitest run apps/web/test/commands.test.ts
```

预期：通过，显示 `Tests 16 passed (16)`。

- [x] **Step 5: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(web): 编辑命令"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
