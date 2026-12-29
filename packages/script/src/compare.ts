import type { Node as PMNode } from '@tiptap/pm/model'
import { diffChars } from 'diff'
import { FIELD_KINDS, KIND_LABELS, toKind } from './kinds.ts'
import { longestRun } from './order.ts'
import { buildOutline, namesOf, readShot } from './outline.ts'
import type { ShotContent } from './outline.ts'
import { formatSeconds } from './seconds.ts'

export interface TextPart {
  type: 'same' | 'added' | 'removed'
  text: string
}

export interface ChangeDetail {
  label: string
  parts: TextPart[]
}

export interface Change {
  /** 只用来区分各条。 */
  key: string
  /** 「第 3 镜」「格」「说明文字」。删掉的用原来的镜号。 */
  title: string
  /** same 是只挪了位置。 */
  kind: 'added' | 'removed' | 'changed' | 'same'
  /** 挪过的，原来在哪。 */
  movedFrom: string | null
  /** 字没变，只改了粗体、标题级别这些。 */
  formatOnly: boolean
  details: ChangeDetail[]
  /** details 里没有文字时，写出开头几个字，好认出是哪一块。 */
  hint: string
}

export interface ChangeGroup {
  title: string
  changes: Change[]
}

/** 只列有变化的。四个数都只数镜。 */
export interface Comparison {
  groups: ChangeGroup[]
  added: number
  removed: number
  moved: number
  changed: number
}

/** 差得太多时逐字找相同的没有意义，也很慢，整段算换掉。 */
const MAX_EDITS = 2_000
/** 两处改动中间，相同的不到这么多字就并进改动里，不然大改的一段会碎得没法读。 */
const MIN_SAME = 3
const HINT_LENGTH = 60
/** 没改的长段落，只留改动旁边这么多字。 */
const NEARBY = 30

const replaced = (before: string, after: string): TextPart[] => {
  const parts: TextPart[] = [
    { type: 'removed', text: before },
    { type: 'added', text: after },
  ]
  return parts.filter(({ text }) => text)
}

/** 逐字对比。 */
export function compareText(before: string, after: string): TextPart[] {
  const raw = diffChars(before, after, { maxEditLength: MAX_EDITS })
  if (!raw) return replaced(before, after)
  const parts: TextPart[] = []
  let removed = ''
  let added = ''
  const flush = () => {
    parts.push(...replaced(removed, added))
    removed = added = ''
  }
  raw.forEach((piece, i) => {
    if (piece.removed) removed += piece.value
    else if (piece.added) added += piece.value
    else {
      const next = raw.slice(i + 1, i + 3)
      const isBetween = (removed || added) && next.length > 0
      // 只加了字、只删了字的，碎一点也看得清。
      const isRewritten = (removed || next.some((one) => one.removed)) && (added || next.some((one) => one.added))
      if (isBetween && isRewritten && [...piece.value].length < MIN_SAME) {
        removed += piece.value
        added += piece.value
      } else {
        flush()
        parts.push({ type: 'same', text: piece.value })
      }
    }
  })
  flush()
  return parts
}

/** 省掉离改动远的字，一眼能看到改了哪里。省不了几个字的不动。 */
export function nearChanges(parts: readonly TextPart[]): TextPart[] {
  if (parts.length === 1) return [...parts]
  return parts.map((part, i) => {
    const letters = [...part.text]
    const head = i > 0 ? NEARBY : 0
    const tail = i < parts.length - 1 ? NEARBY : 0
    if (part.type !== 'same' || letters.length <= head + tail + NEARBY) return part
    const text = [...letters.slice(0, head), '…', ...letters.slice(letters.length - tail)].join('')
    return { type: 'same', text }
  })
}

interface Block {
  node: PMNode
  kind: 'segment' | 'shot' | 'note'
  /** 自己的编号和里面各段的编号。 */
  ids: string[]
  title: string
  /** 挪走以后，写「原来在哪」用。 */
  place: string
  /** 另一份里的同一块。 */
  twin: Block | null
  isMoved: boolean
}

const TITLES: Record<string, string> = { segment: '格', horizontalRule: '分隔线' }

function readBlocks(doc: PMNode): Block[] {
  const outline = buildOutline(doc, 0)
  const names = namesOf(outline)
  const numbers = new Map(outline.segments.flatMap(({ shots }) => shots).map(({ pos, no }) => [pos, no]))
  const blocks: Block[] = []
  let segmentCount = 0
  let previous = ''
  doc.forEach((node, pos) => {
    const type = node.type.name
    const kind = type === 'segment' || type === 'shot' ? type : 'note'
    // 空行不算内容。
    if (kind === 'note' && type !== 'horizontalRule' && !node.textContent.trim()) return
    const ids = node.attrs.id ? [String(node.attrs.id)] : []
    node.descendants((child) => {
      if (child.attrs.id) ids.push(String(child.attrs.id))
    })
    const name = names.get(pos)
    const no = numbers.get(pos)
    if (kind === 'segment') segmentCount += 1
    blocks.push({
      node,
      kind,
      ids,
      title: no ? `第 ${no} 镜` : (TITLES[type] ?? '说明文字'),
      place: kind === 'segment' ? `第 ${segmentCount} 格` : (name ?? (previous ? `${previous}后面` : '开头')),
      twin: null,
      isMoved: false,
    })
    previous = name ?? previous
  })
  return blocks
}

/** 按编号找出两份里的同一块。代码块、分隔线没有编号，内容一样就算。 */
function pair(before: readonly Block[], after: readonly Block[]): void {
  const owners = new Map(before.flatMap((block) => block.ids.map((id) => [id, block] as const)))
  const isFree = (block: Block, other: Block) => !other.twin && other.kind === block.kind
  for (const block of after) {
    const twin =
      block.ids.length > 0
        ? block.ids.flatMap((id) => owners.get(id) ?? []).find((other) => isFree(block, other))
        : before.find((other) => other.ids.length === 0 && isFree(block, other) && other.node.eq(block.node))
    if (!twin) continue
    block.twin = twin
    twin.twin = block
  }
}

/**
 * 先看两边都有的格，顺序变了的是格移动。其他的归到它前面最近的、两边都有的格：
 * 换了格，或者在同一格里顺序变了，才算移动。所以整格搬走、插入一格、取消一格，里面的镜都不算。
 */
function markMoved(before: readonly Block[], after: readonly Block[]): void {
  const order = new Map(before.map((block, i) => [block, i]))
  const mark = (blocks: readonly Block[]) => {
    const isShot = (i: number) => blocks[i]!.kind === 'shot'
    const places = blocks.map(({ twin }) => order.get(twin!)!)
    // 镜和说明文字换了位置，算说明文字挪的。
    const staying = longestRun(places, (i) => (isShot(i) ? 1_001 : 1_000))
    blocks.forEach((block, i) => (block.isMoved = !staying.has(i)))
  }
  const homes = (blocks: readonly Block[]) => {
    let home: Block | null = null
    return new Map(blocks.map((block) => [block, block.kind === 'segment' && block.twin ? (home = block) : home]))
  }
  const oldHomes = homes(before)
  const inside = new Map<Block | null, Block[]>()
  const segments: Block[] = []
  for (const [block, home] of homes(after)) {
    if (!block.twin) continue
    if (block.kind === 'segment') segments.push(block)
    else if ((oldHomes.get(block.twin)?.twin ?? null) !== home) block.isMoved = true
    else inside.set(home, [...(inside.get(home) ?? []), block])
  }
  mark(segments)
  for (const blocks of inside.values()) mark(blocks)
}

const compareWords = (label: string, before: string, after: string): ChangeDetail[] =>
  before === after ? [] : [{ label, parts: compareText(before, after) }]

function compareImages(before: readonly string[], after: readonly string[]): ChangeDetail[] {
  const added = after.filter((id) => !before.includes(id)).length
  const removed = before.filter((id) => !after.includes(id)).length
  const said = [added && `加了 ${added} 张`, removed && `去掉 ${removed} 张`].filter(Boolean).join('，')
  if (!said && before.join() === after.join()) return []
  return [{ label: '参考图', parts: [{ type: 'same', text: said || '换了顺序' }] }]
}

/** 一个值换成另一个。两边都有这一块时，空着的写成 blank。 */
function compareValues<T>(label: string, before: T | null, after: T | null, read: (from: T) => string, blank: string) {
  const say = (from: T | null) => (from ? read(from) || (before && after ? blank : '') : '')
  const [old, now] = [say(before), say(after)]
  return old === now ? [] : [{ label, parts: replaced(old, now) }]
}

const wordsOf = (shot: ShotContent | null) =>
  FIELD_KINDS.map((kind) => [KIND_LABELS[kind], shot?.texts[kind].join('\n') ?? ''] as const)

function compareShots(before: ShotContent | null, after: ShotContent | null) {
  const seconds = (shot: ShotContent) => (shot.seconds === null ? '' : `${formatSeconds(shot.seconds)} 秒`)
  const count = (shot: ShotContent) => (shot.images.length > 0 ? `${shot.images.length} 张` : '')
  const old = wordsOf(before)
  return {
    values: [
      ...compareValues('时长', before, after, seconds, '没填'),
      ...compareValues('景别', before, after, (shot) => shot.size ?? '', '没选'),
      ...(before && after
        ? compareImages(before.images, after.images)
        : compareValues('参考图', before, after, count, '')),
    ],
    words: wordsOf(after).flatMap(([label, text], i) => compareWords(label, old[i]![1], text)),
  }
}

function compareSegments(before: PMNode | null, after: PMNode | null) {
  const target = ({ attrs }: PMNode) => (attrs.targetSeconds ? `${formatSeconds(Number(attrs.targetSeconds))} 秒` : '')
  return {
    values: [
      ...compareWords('标题', before?.textContent ?? '', after?.textContent ?? ''),
      ...compareValues('目标时长', before, after, target, '默认'),
    ],
    words: [],
  }
}

const textOf = (note: PMNode | null): string =>
  note?.textBetween(0, note.content.size, '\n', ({ type }) => (type.name === 'hardBreak' ? '\n' : '')) ?? ''

/** 除了字以外的样子：粗体、标题级别、列表层级。编号和镜里的空段落不算。 */
function lookOf(node: PMNode): string {
  if (node.type.name !== 'shot')
    return JSON.stringify(node, (key, value: unknown) => (key === 'id' ? undefined : value))
  const fields = node.children.filter((child) => child.textContent.trim())
  return JSON.stringify(
    FIELD_KINDS.map((kind) => fields.filter(({ attrs }) => toKind(attrs.kind) === kind).map(({ content }) => content)),
  )
}

function hintOf({ node, kind }: Block): string {
  if (kind === 'segment') return ''
  const text = kind === 'shot' ? (wordsOf(readShot(node)).find(([, words]) => words)?.[1] ?? '') : textOf(node)
  return [...text.replace(/\s+/g, ' ').trim()].slice(0, HINT_LENGTH).join('')
}

/** 两边的同一块。只有 before 是删掉的，只有 after 是新增的。 */
interface Pair {
  before: Block | null
  after: Block | null
}

function describe({ before, after }: Pair): Change | null {
  const { title, kind, ids } = (after ?? before)!
  const [old, now] = [before?.node ?? null, after?.node ?? null]
  const { values, words }: { values: ChangeDetail[]; words: ChangeDetail[] } =
    kind === 'shot'
      ? compareShots(old && readShot(old), now && readShot(now))
      : kind === 'segment'
        ? compareSegments(old, now)
        : { values: [], words: compareWords('文字', textOf(old), textOf(now)) }
  const details = [...values, ...words]
  const isSame = old !== null && now !== null
  const formatOnly = isSame && details.length === 0 && !old.eq(now) && lookOf(old) !== lookOf(now)
  const isMoved = after?.isMoved ?? false
  if (isSame && details.length === 0 && !formatOnly && !isMoved) return null
  const change = !before ? 'added' : !after ? 'removed' : details.length > 0 || formatOnly ? 'changed' : 'same'
  return {
    key: `${change} ${ids[0] ?? title}`,
    title,
    kind: change,
    movedFrom: isMoved ? before!.place : null,
    formatOnly,
    details,
    hint: isSame && words.length === 0 ? hintOf(after!) : '',
  }
}

/** 按现在的格分组。删掉的排在它原来前面那一块的后面；整格删掉的单独成一组。 */
function group(before: readonly Block[], after: readonly Block[]) {
  const nameOf = ({ node }: Block) => node.textContent || '没有标题的格'
  const groups: { title: string; pairs: Pair[] }[] = [{ title: '开头', pairs: [] }]
  for (const block of after) {
    if (block.kind === 'segment') groups.push({ title: nameOf(block), pairs: [] })
    groups.at(-1)!.pairs.push({ before: block.twin, after: block })
  }
  let home = groups[0]!
  let above: Block[] = []
  for (const block of before) {
    if (block.kind === 'segment') {
      above = []
      const now = groups.find(({ pairs }) => pairs[0]?.before === block)
      if (!now) groups.splice(groups.indexOf(home) + 1, 0, { title: nameOf(block), pairs: [] })
      home = now ?? groups[groups.indexOf(home) + 1]!
    }
    if (!block.twin) {
      const { pairs } = home
      const nearest = above.findLast((one) => pairs.some((pair) => pair.before === one))
      const at = nearest ? pairs.findIndex((pair) => pair.before === nearest) : -1
      pairs.splice(at + 1, 0, { before: block, after: null })
    }
    above.push(block)
  }
  return groups
}

/** 从 before 到 after 改了什么。 */
export function compareScripts(before: PMNode, after: PMNode): Comparison {
  const [old, now] = [readBlocks(before), readBlocks(after)]
  pair(old, now)
  markMoved(old, now)
  const comparison: Comparison = { groups: [], added: 0, removed: 0, moved: 0, changed: 0 }
  for (const { title, pairs } of group(old, now)) {
    const changes: Change[] = []
    for (const one of pairs) {
      const change = describe(one)
      if (!change) continue
      changes.push(change)
      if ((one.after ?? one.before)!.kind !== 'shot') continue
      if (change.kind !== 'same') comparison[change.kind] += 1
      if (change.movedFrom) comparison.moved += 1
    }
    if (changes.length > 0) comparison.groups.push({ title, changes })
  }
  return comparison
}
