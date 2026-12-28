import { newId, WITH_ID } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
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
 * 别人正在写的内容块不能删、不能分开，也不能换成别的类型：那样对方后面打的字会丢。改里面的文字不受限制。
 * 移动和撤销不经过这里，由 actions.ts 和撤销管理器各自处理。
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
