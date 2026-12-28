import { newId, WITH_ID } from '@juben/script'
import type { ResolvedPos } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { AttrStep } from '@tiptap/pm/transform'
import type { DecorationSet } from '@tiptap/pm/view'
import { yCursorPluginKey, ySyncPluginKey } from '@tiptap/y-tiptap'
import { blocksOf } from './blocks.ts'
import { SPLIT_META } from './commands.ts'

/** 这次改动是从协作数据来的：别人写的，或者移动、撤销这类直接改数据的操作。 */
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
 * 其他按法的删除，比如 Mac 上的 Ctrl + K、「编辑」菜单，浏览器会直接改页面，编辑器事后才知道。
 * 动手之前先问一遍，和按退格、Delete 一样处理。
 */
export const otherDeletesPlugin = (backspace: () => boolean, forwardDelete: () => boolean): Plugin =>
  new Plugin({
    props: {
      handleDOMEvents: {
        beforeinput(view, event) {
          const direction = /^delete\w+(Backward|Forward)$/.exec(event.inputType)?.[1]
          if (!direction || view.composing) return false
          const isHandled = direction === 'Backward' ? backspace() : forwardDelete()
          if (isHandled) event.preventDefault()
          return isHandled
        },
      },
    },
  })

/**
 * 别人正在写的地方不能删，不能拆开、并走，也不能换成别的类型：那样对方接着打的字会丢，或者跑到别处去。
 * 改里面的文字、在前后加内容不受限制。移动和撤销不经过这里，由 actions.ts 和撤销管理器各自处理。
 */
export const writersPlugin = (onBlocked: (names: string[]) => void): Plugin =>
  new Plugin({
    filterTransaction(tr, state) {
      const { writers } = blocksOf(state)
      // 只改属性不影响别人打字。
      const isHarmless = tr.steps.every((step) => step instanceof AttrStep)
      if (writers.size === 0 || isHarmless || isFromCollab(tr)) return true
      const split = tr.getMeta(SPLIT_META) as string | undefined
      const blocked = new Set<string>()
      for (const { id, start } of busyPlaces(state, writers)) {
        const $start = state.doc.resolve(start)
        if (id === split || !staysPut($start, tr) || !keepsLines($start, tr)) blocked.add(writers.get(id)!.name)
      }
      if (blocked.size === 0) return true
      onBlocked([...blocked])
      return false
    },
  })

/** 别人正在写的每一块，内容从哪里开始。镜里的各段没有编号，对方的光标在哪一段，就算正在写哪一段。 */
function busyPlaces(state: EditorState, writers: ReadonlyMap<string, unknown>): { id: string; start: number }[] {
  const carets = yCursorPluginKey.getState(state) as DecorationSet
  const places: { id: string; start: number }[] = []
  state.doc.descendants((node, pos) => {
    const id = node.attrs.id as string | undefined
    if (!id || !writers.has(id)) return !node.isTextblock
    places.push({ id, start: pos + 1 })
    if (node.isTextblock) return false
    node.forEach((child, offset) => {
      const start = pos + 1 + offset + 1
      if (child.isTextblock && carets.find(start, start + child.content.size).length > 0) places.push({ id, start })
    })
    return true
  })
  return places
}

/** 从这一块往外，每一层改完以后都还是原来那个节点，里面的内容也还在它里面。 */
function staysPut($start: ResolvedPos, { mapping, doc }: Transaction): boolean {
  for (let depth = $start.depth; depth > 0; depth -= 1) {
    const [from, to] = [$start.start(depth), $start.end(depth)]
    const before = mapping.map($start.before(depth), 1)
    if (mapping.map(from, -1) !== before + 1) return false
    for (const $edge of [doc.resolve(mapping.map(from, 1)), doc.resolve(mapping.map(to, -1))]) {
      const isInside = $edge.depth === depth && $edge.before() === before
      if (!isInside || $edge.parent.type !== $start.node(depth).type) return false
    }
  }
  return true
}

/**
 * 段落里的换行把字隔成几行，协作数据里每一行单独存。前面多了或少了换行，后面的字会删掉重建，
 * 所以原来的字都要还在第几行就是第几行。在最后加换行不影响。
 */
function keepsLines($start: ResolvedPos, { mapping, doc }: Transaction): boolean {
  let isKept = true
  $start.parent.forEach((child, offset) => {
    if (!child.isText) return
    const [from, to] = [$start.pos + offset, $start.pos + offset + child.nodeSize]
    const line = lineOf($start.doc.resolve(from))
    isKept &&= lineOf(doc.resolve(mapping.map(from, 1))) === line && lineOf(doc.resolve(mapping.map(to, -1))) === line
  })
  return isKept
}

/** 这个位置在它那一段的第几行，从 0 数起。 */
function lineOf($pos: ResolvedPos): number {
  let breaks = 0
  $pos.parent.forEach((child, offset) => {
    if (child.isInline && !child.isText && offset < $pos.parentOffset) breaks += 1
  })
  return breaks
}
