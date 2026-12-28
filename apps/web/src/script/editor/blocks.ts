import type { Person } from '@juben/contract'
import { buildOutline, formatTotal, toKind, toTenths } from '@juben/script'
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
  /** 分镜表里勾选的镜。 */
  picked: ReadonlySet<string>
  /** 光标所在的镜，分镜表里它自动展开。 */
  activeId: string | null
  decorations: DecorationSet
}

/** 传给镜和格的界面用的信息。 */
export interface BlockSpec {
  picked?: boolean
  total?: string
  missing?: number
  target?: string
}
export const specOf = (decorations: readonly Decoration[]): BlockSpec =>
  Object.assign({}, ...decorations.map(({ spec }) => spec as BlockSpec)) as BlockSpec

const key = new PluginKey<BlocksState>('blocks')
export const blocksOf = (state: EditorState): BlocksState => key.getState(state)!

/** 改这里管的状态，例如勾选。不动文档。 */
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
 * 算出镜号、合计、谁在写、勾选，作为属性挂在内容块的网页元素上，由样式表显示。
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
          picked: new Set(),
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
  const { outline, writers, picked, activeId } = state
  const found: Decoration[] = []
  const mark = (pos: number, node: PMNode, attrs: Record<string, string>, spec?: BlockSpec) =>
    found.push(Decoration.node(pos, pos + node.nodeSize, attrs, spec))

  const shots = new Map(outline.segments.flatMap(({ shots }) => shots).map((shot) => [shot.pos, shot]))
  const segments = new Map(outline.segments.map((segment) => [segment.pos, segment]))
  doc.forEach((node, pos) => {
    const shot = shots.get(pos)
    if (shot) {
      const isPicked = picked.has(shot.id)
      const classes = [shot.id === activeId ? 'is-active' : '', isPicked ? 'is-picked' : '']
      mark(pos, node, { 'data-no': String(shot.no), class: classes.join(' ').trim() }, { picked: isPicked })
      stackFields(node, pos, mark)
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

/** 分镜表里同一类有好几段时，上下叠在同一列。只有一段的由样式表处理。 */
function stackFields(
  shot: PMNode,
  pos: number,
  mark: (pos: number, node: PMNode, attrs: Record<string, string>) => void,
) {
  const counts = new Map<string, number>()
  shot.forEach((child) => {
    if (child.type.name === 'field')
      counts.set(toKind(child.attrs.kind), (counts.get(toKind(child.attrs.kind)) ?? 0) + 1)
  })
  const rows = Math.max(0, ...counts.values())
  if (rows < 2) return
  mark(pos, shot, { style: `grid-template-rows: repeat(${rows - 1}, auto) 1fr` })
  const seen = new Map<string, number>()
  shot.forEach((child, offset) => {
    if (child.type.name !== 'field') return
    const kind = toKind(child.attrs.kind)
    const row = (seen.get(kind) ?? 0) + 1
    seen.set(kind, row)
    mark(pos + 1 + offset, child, { style: `grid-row: ${row} / ${row === counts.get(kind) ? -1 : row + 1}` })
  })
}
