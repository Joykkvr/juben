import { DEFAULT_KINDS, FIELD_KINDS, importInto, toKind } from '@juben/script'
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

/** 选中的范围里有没有镜或格。 */
export function touchesShots({ doc, selection }: EditorState): boolean {
  let found = false
  doc.nodesBetween(selection.from, selection.to, (node) => {
    found ||= ['shot', 'segment'].includes(node.type.name)
    return false
  })
  return found
}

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

/** 回车：在同一类里另起一段；在空段上再按一次，新建下一镜。 */
export const enter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (empty && isField($from.parent) && $from.parent.content.size === 0) return nextShot(state, dispatch)
  return splitField(state, dispatch)
}

/** 不管是不是空段，都在同一类里另起一段。格标题只有一行，改成在下面新建一镜。 */
export const splitField: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  if (!$from.sameParent($to)) return false
  if ($from.parent.type.name === 'segment') return nextShot(state, dispatch)
  if (!isField($from.parent)) return false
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

/** 把带镜头标记的文字放进来：光标在空段落就替换它，否则放在所在内容块的后面。 */
export function insertImported(state: EditorState, markdown: string, scriptDefault: number): Transaction {
  const { $to } = state.selection
  const nodes = importInto(markdown, scriptDefault).map((json) => state.schema.nodeFromJSON(json))
  const isBlank = $to.depth === 1 && $to.parent.type.name === 'paragraph' && $to.parent.content.size === 0
  const at = isBlank ? $to.before(1) : afterBlock($to)
  const tr = state.tr.replaceWith(at, afterBlock($to), nodes)
  return tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView()
}

/** 标题设为格，格变回标题。 */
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

export function segmentToHeading(state: EditorState, pos: number): Transaction {
  const node = state.doc.nodeAt(pos)!
  const heading = state.schema.nodes.heading!.create({ id: node.attrs.id as string | null, level: 2 }, node.content)
  return state.tr.replaceWith(pos, pos + node.nodeSize, heading)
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
