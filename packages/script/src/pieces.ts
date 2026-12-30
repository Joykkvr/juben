import type { JSONContent } from '@tiptap/core'
import { Fragment } from '@tiptap/pm/model'
import type { Node as PMNode } from '@tiptap/pm/model'
import type * as Y from 'yjs'
import { removeBlocks } from './blocks.ts'
import { newId } from './ids.ts'
import { DEFAULT_KINDS, detectSize, FIELD_KINDS, toKind, toSize } from './kinds.ts'
import type { FieldKind, ShotSize } from './kinds.ts'
import { withBlockIds } from './markdown/import.ts'
import { parseInline, plainText, serializeInline } from './markdown/inline.ts'
import { parseNotes, serializeNotes } from './markdown/notes.ts'
import { scriptSchema } from './nodes.ts'
import { buildOutline, readShot } from './outline.ts'
import { relocate } from './relocate.ts'
import { idIn, idOf, insertBlocks, writeBlock } from './rewrite.ts'
import { toTenths } from './seconds.ts'
import { linesOf, oneLine } from './text.ts'
import { contentOf, readScriptDoc } from './ydoc.ts'

/** 给 Agent 看、让 Agent 改的剧本：一块一块的，每块带着编号。 */

export const PIECE_TYPES = ['segment', 'shot', 'text'] as const
export type PieceType = (typeof PIECE_TYPES)[number]

/** 一块里能写的。镜里的每一类文字一行一段，可以有 **粗体** 和 *斜体*。 */
export interface PieceContent extends Partial<Record<FieldKind, string>> {
  title?: string
  /** 0 表示用剧本默认的。 */
  targetSeconds?: number
  /** 0 表示清空。 */
  seconds?: number
  size?: ShotSize | '无'
  markdown?: string
}

export interface Piece extends PieceContent {
  /** 分隔线和代码块没有编号，只能看。 */
  id: string
  type: PieceType
  /** 镜号，每格从 1 数起。 */
  no?: number
  totalSeconds?: number
  /** 有几张参考图。 */
  images?: number
}

export interface NewPiece extends PieceContent {
  type: PieceType
}

/** after 是一块的编号，或者 start、end。四样依次做：插、挪、改、删。 */
export interface Patch {
  insert: { after: string; pieces: NewPiece[] }[]
  move: { ids: string[]; after: string }[]
  update: ({ id: string } & PieceContent)[]
  remove: string[]
}

/** 有一处对不上，一处都没改。说明是写给 Agent 看的。 */
export class PatchError extends Error {}

const NAMES: Record<PieceType, string> = { segment: '格', shot: '镜', text: '普通文字' }
const PARTS: Record<PieceType, readonly string[]> = {
  segment: ['title', 'targetSeconds'],
  shot: ['seconds', 'size', ...FIELD_KINDS],
  text: ['markdown'],
}

const typeOf = ({ type: { name } }: PMNode): PieceType => (name === 'segment' || name === 'shot' ? name : 'text')
const isKind = (node: JSONContent, kind: FieldKind): boolean =>
  node.type === 'field' && toKind(node.attrs?.kind) === kind
const isFilled = (node: JSONContent): boolean => (node.content ?? []).some(({ text }) => text?.trim())
const childrenOf = (node: PMNode): JSONContent[] => (node.toJSON() as JSONContent).content ?? []

const readText = (children: JSONContent[], kind: FieldKind): string =>
  children
    .filter((child) => isKind(child, kind) && isFilled(child))
    .map((child) => oneLine(serializeInline(child.content, 'field')))
    .join('\n')
const readNotes = (node: PMNode): string => serializeNotes([node.toJSON() as JSONContent])

/** 空着的不列出来。 */
export function readPieces(doc: PMNode, defaultTarget: number): Piece[] {
  const { segments } = buildOutline(doc, defaultTarget)
  const segmentAt = new Map(segments.filter(({ id }) => id !== null).map((segment) => [segment.pos, segment]))
  const shotAt = new Map(segments.flatMap(({ shots }) => shots).map((shot) => [shot.pos, shot]))
  const pieces: Piece[] = []
  doc.forEach((node, pos) => {
    const [id, type] = [idOf(node), typeOf(node)]
    if (type === 'text') pieces.push({ id, type, markdown: readNotes(node) })
    else if (type === 'segment') {
      const { title, targetTenths, totalTenths } = segmentAt.get(pos)!
      pieces.push({ id, type, title, targetSeconds: targetTenths / 10, totalSeconds: totalTenths / 10 })
    } else {
      const { seconds, size, images } = readShot(node)
      const children = childrenOf(node)
      const texts = FIELD_KINDS.map((kind) => [kind, readText(children, kind)] as const).filter(([, text]) => text)
      pieces.push({
        id,
        type,
        no: shotAt.get(pos)!.no,
        ...(seconds !== null && { seconds }),
        ...(size && { size }),
        ...Object.fromEntries(texts),
        ...(images.length > 0 && { images: images.length }),
      })
    }
  })
  return pieces
}

const byId = (doc: PMNode) => new Map(doc.children.map((node) => [idOf(node), node]))

/** 这几块里，从那时到现在被别人改过的、删掉的、新加的。只挪了位置的不算。 */
export function changedSince(before: PMNode, now: PMNode, ids: readonly string[]): string[] {
  const [old, current] = [byId(before), byId(now)]
  return ids.filter((id) => {
    const [was, is] = [old.get(id), current.get(id)]
    return was && is ? !is.eq(was) : was !== is
  })
}

/**
 * 改完以后，Agent 见过的样子：它自己动过的几块是新的，别的还是它原来读到的。
 * 别人在这期间改的它没有看到，下次要动那几块时，得看得出来。
 */
export function seenAfter(before: PMNode, after: PMNode, own: readonly string[]): PMNode {
  const old = byId(before)
  const seen = after.children.flatMap((node) => (own.includes(idOf(node)) ? node : (old.get(idOf(node)) ?? [])))
  return after.copy(Fragment.from(seen))
}

/** 写了这种内容块没有的东西。 */
function check(type: PieceType, content: PieceContent, id?: string): void {
  const extra = Object.entries(content).find(([name, value]) => value !== undefined && !PARTS[type].includes(name))
  if (!extra) return
  throw new PatchError(`${id === undefined ? NAMES[type] : `「${id}」是${NAMES[type]}，`}没有 ${extra[0]}`)
}

const cleanNotes = (markdown: string): string =>
  markdown
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]|[\p{Cs}\uFFFE\uFFFF]/gu, ' ')
    .trim()

/** 里面第一个有编号的。列表、表格自己没有，是它们里面的第一段。 */
function firstWithId(nodes: JSONContent[]): JSONContent | undefined {
  for (const node of nodes) {
    const found = node.attrs?.id ? node : firstWithId(node.content ?? [])
    if (found) return found
  }
  return undefined
}

const lineOf = (text: string): JSONContent[] => (oneLine(text) ? [{ type: 'text', text: oneLine(text) }] : [])
const fieldOf = (kind: FieldKind, line: string): JSONContent => ({
  type: 'field',
  attrs: { kind },
  content: parseInline(line, 'field'),
})
/** 0 是清空。 */
const roundSeconds = (seconds: number): number | null => toTenths(seconds) / 10 || null
/** 和剧本默认的一样就不单独记，以后改默认值时它会跟着变。 */
const targetOf = (seconds: number, defaultTarget: number): number | null =>
  toTenths(seconds) === toTenths(defaultTarget) ? null : roundSeconds(seconds)

function blocksOf({ type, ...content }: NewPiece, defaultTarget: number): JSONContent[] {
  check(type, content)
  if (type === 'text') {
    const blocks = withBlockIds(parseNotes(cleanNotes(content.markdown ?? '')))
    if (blocks.length === 0) throw new PatchError('普通文字要写 markdown')
    return blocks
  }
  if (type === 'segment') {
    const targetSeconds = targetOf(content.targetSeconds ?? 0, defaultTarget)
    return [{ type, attrs: { id: newId(), targetSeconds }, content: lineOf(content.title ?? '') }]
  }
  const { visual = '', camera = '', seconds = 0, size } = content
  const written = FIELD_KINDS.flatMap((kind) => linesOf(content[kind] ?? '').map((line) => fieldOf(kind, line)))
  // 没写的画面、镜头、音效留空位在最后，和导入、新建一镜时一样。
  const empty = DEFAULT_KINDS.filter((kind) => !written.some((field) => isKind(field, kind)))
  const attrs = {
    id: newId(),
    seconds: roundSeconds(seconds),
    size: size === undefined ? detectSize(plainText(visual), plainText(camera)) : toSize(size),
  }
  return [{ type, attrs, content: [...written, ...empty.map((kind) => fieldOf(kind, ''))] }]
}

/** 新剧本的正文。什么都没有时，放一个空段落。 */
export function newBlocks(pieces: readonly NewPiece[], defaultTarget: number): JSONContent[] {
  const blocks = pieces.flatMap((piece) => blocksOf(piece, defaultTarget))
  return blocks.length > 0 ? blocks : withBlockIds([{ type: 'paragraph' }])
}

/** 换掉镜里的一类文字，还放在原来的位置。别的文字和参考图不动。 */
function withText(children: JSONContent[], kind: FieldKind, text: string): JSONContent[] {
  const lines = linesOf(text)
  if (lines.join('\n') === readText(children, kind)) return children
  const own = children.flatMap((child, i) => (isKind(child, kind) ? [i] : []))
  const filled = own.filter((i) => isFilled(children[i]!))
  const slots = filled.length > 0 ? filled : own.slice(0, 1)
  // 画面、镜头、音效删空了也留一行，好接着填。
  const isLast = lines.length === 0 && filled.length === own.length && DEFAULT_KINDS.includes(kind)
  const fields = (isLast ? [''] : lines).map((line) => fieldOf(kind, line))
  if (slots.length === 0) {
    const later = FIELD_KINDS.slice(FIELD_KINDS.indexOf(kind) + 1)
    const at = children.findIndex((child) => later.some((other) => isKind(child, other)))
    return at < 0 ? [...children, ...fields] : children.toSpliced(at, 0, ...fields)
  }
  return children.flatMap((child, i) => {
    const n = slots.indexOf(i)
    if (n < 0) return [child]
    return fields.slice(n, n === slots.length - 1 ? undefined : n + 1)
  })
}

/** 改好以后的样子。普通文字可能变成几块，第一块还用原来的编号，挂在上面的评论才在。 */
function changed(node: PMNode, change: PieceContent, defaultTarget: number): JSONContent[] {
  const json = node.toJSON() as JSONContent
  const type = typeOf(node)
  const id = idOf(node)
  check(type, change, id)
  if (type === 'text') {
    const { markdown } = change
    if (markdown === undefined || cleanNotes(markdown) === cleanNotes(readNotes(node))) return [json]
    const blocks = withBlockIds(parseNotes(cleanNotes(markdown)))
    if (blocks.length === 0) throw new PatchError(`「${id}」的 markdown 是空的，要删掉它请用 remove`)
    const first = firstWithId(blocks)
    if (first) first.attrs = { ...first.attrs, id }
    return blocks
  }
  if (type === 'segment') {
    const { title, targetSeconds } = change
    return [
      {
        ...json,
        attrs: {
          ...json.attrs,
          ...(targetSeconds !== undefined && { targetSeconds: targetOf(targetSeconds, defaultTarget) }),
        },
        ...(title !== undefined && oneLine(title) !== oneLine(node.textContent) && { content: lineOf(title) }),
      },
    ]
  }
  const { seconds, size } = change
  return [
    {
      ...json,
      attrs: {
        ...json.attrs,
        ...(seconds !== undefined && { seconds: roundSeconds(seconds) }),
        ...(size !== undefined && { size: toSize(size) }),
      },
      content: FIELD_KINDS.reduce((children, kind) => {
        const text = change[kind]
        return text === undefined ? children : withText(children, kind, text)
      }, json.content ?? []),
    },
  ]
}

/** 按写的顺序挪到 after 后面。本来就挨着的不动，别人正在里面打的字才不会受影响。 */
function moveAfter(transaction: Y.Transaction, content: Y.XmlFragment, ids: readonly string[], after: string): void {
  const moving = new Set(ids)
  const itemOf = (matches: (id: string) => boolean): Y.Item | null =>
    (content.toArray() as Y.XmlElement[]).findLast((block) => matches(idIn(block)))?._item ?? null
  let left = after === 'start' ? null : itemOf((id) => (after === 'end' ? !moving.has(id) : id === after))
  for (const id of moving) {
    const block = itemOf((other) => other === id)!
    const right = left ? left.right : content._start
    let next = right
    while (next?.deleted) next = next.right
    left = next === block ? block : relocate(transaction, block, left, right)
  }
}

/**
 * 一次改好几处，要么都改，要么都不改。没提到的一个都不动。
 * 返回每一处新插进去的几块的编号。
 */
export function applyPatch(ydoc: Y.Doc, { insert, move, update, remove }: Patch, defaultTarget: number): string[][] {
  const known = new Map(readScriptDoc(ydoc).children.map((node) => [idOf(node), node]))
  known.delete('')
  const find = (id: string): PMNode => {
    const node = known.get(id)
    if (!node) throw new PatchError(`没有编号是「${id}」的内容块`)
    return node
  }
  const checkPlace = (after: string) => void (after === 'start' || after === 'end' || find(after))
  const toNodes = (blocks: JSONContent[]) => blocks.map((block) => scriptSchema.nodeFromJSON(block))

  // 都核对过、准备好了再动手，不会只改一半。
  const added = insert.map(({ after, pieces }) => {
    checkPlace(after)
    return { after, nodes: toNodes(pieces.flatMap((piece) => blocksOf(piece, defaultTarget))) }
  })
  for (const { ids, after } of move) {
    checkPlace(after)
    for (const id of ids) {
      find(id)
      if (id === after) throw new PatchError(`不能把「${id}」挪到它自己后面`)
    }
  }
  const changes = new Map<string, PieceContent>()
  for (const { id, ...change } of update) changes.set(id, { ...changes.get(id), ...change })
  const updated = [...changes].map(([id, change]) => ({ id, nodes: toNodes(changed(find(id), change, defaultTarget)) }))
  remove.forEach(find)

  const content = contentOf(ydoc)
  const indexOf = (id: string) => (content.toArray() as Y.XmlElement[]).findIndex((block) => idIn(block) === id)
  ydoc.transact((transaction) => {
    // 插在同一块后面的放在一起，先写的在前面。
    for (const after of new Set(added.map((one) => one.after))) {
      const nodes = added.filter((one) => one.after === after).flatMap((one) => one.nodes)
      insertBlocks(ydoc, after === 'start' ? 0 : after === 'end' ? content.length : indexOf(after) + 1, nodes)
    }
    for (const { ids, after } of move) moveAfter(transaction, content, ids, after)
    for (const {
      id,
      nodes: [first, ...rest],
    } of updated) {
      const at = indexOf(id)
      if ((content.get(at) as Y.XmlElement).nodeName === first!.type.name) writeBlock(ydoc, at, first!)
      else {
        content.delete(at, 1)
        insertBlocks(ydoc, at, [first!])
      }
      insertBlocks(ydoc, at + 1, rest)
    }
    if (remove.length > 0) removeBlocks(content, remove.map(indexOf))
  })
  return added.map(({ nodes }) => nodes.map(idOf))
}
