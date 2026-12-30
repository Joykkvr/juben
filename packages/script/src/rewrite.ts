import type { Node as PMNode } from '@tiptap/pm/model'
import { updateYFragment } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { longestRun } from './order.ts'
import { contentOf } from './ydoc.ts'

/** 列表、表格自己没有编号，用里面第一段的。 */
export function idOf(node: PMNode): string {
  let id = String(node.attrs.id ?? '')
  node.descendants((child) => {
    id ||= String(child.attrs.id ?? '')
    return !id
  })
  return id
}

export function idIn(element: Y.XmlElement): string {
  const own = element.getAttribute('id')
  if (own) return own
  for (const child of element.toArray()) {
    const id = child instanceof Y.XmlElement ? idIn(child) : ''
    if (id) return id
  }
  return ''
}

/**
 * 把正文换成另一份内容，恢复旧版本时用。
 * 没变的、没挪的内容块原样留着，别人正在里面打的字不会丢；其余的删掉重放。
 */
export function rewriteContent(ydoc: Y.Doc, target: PMNode): void {
  const content = contentOf(ydoc)
  ydoc.transact(() => {
    const blocks = content.toArray() as Y.XmlElement[]
    const places = new Map(blocks.map((block, i) => [`${block.nodeName} ${idIn(block)}`, i]))
    const wanted = target.children.map((node) => places.get(`${node.type.name} ${idOf(node)}`) ?? -1)
    const found = wanted.flatMap((place, i) => (place >= 0 ? [i] : []))
    const staying = new Set([...longestRun(found.map((i) => wanted[i]!))].map((n) => found[n]!))
    const kept = new Set([...staying].map((i) => wanted[i]!))
    for (let i = blocks.length - 1; i >= 0; i -= 1) if (!kept.has(i)) content.delete(i, 1)
    target.children.forEach((node, i) => {
      if (!staying.has(i)) content.insert(i, [new Y.XmlElement(node.type.name)])
      writeBlock(ydoc, i, node)
    })
  })
}

/** 让第 i 个内容块变成 node 的样子，种类要一样。 */
export const writeBlock = (ydoc: Y.Doc, i: number, node: PMNode): void =>
  updateYFragment(ydoc, contentOf(ydoc).get(i) as Y.XmlElement, node, { mapping: new Map(), isOMark: new Map() })

/** 插到第 at 个内容块前面，已有的一个都不动。 */
export function insertBlocks(ydoc: Y.Doc, at: number, nodes: readonly PMNode[]): void {
  ydoc.transact(() => {
    contentOf(ydoc).insert(
      at,
      nodes.map((node) => new Y.XmlElement(node.type.name)),
    )
    nodes.forEach((node, i) => writeBlock(ydoc, at + i, node))
  })
}

/**
 * 谁把整份内容恢复成了旧版本。跟着正文一起存、一起同步，
 * 所以每个窗口都会和新内容同一刻知道，当时断着线的窗口连上时也一样。
 */
const restoredIn = (ydoc: Y.Doc) => ydoc.getMap<string>('restored')

/** 和 rewriteContent 放在同一笔改动里。 */
export const noteRestored = (ydoc: Y.Doc, by: string): void => void restoredIn(ydoc).set('by', by)

/** 每恢复一次叫一次。刚打开一份以前恢复过的剧本时，也会叫一次。 */
export const onRestored = (ydoc: Y.Doc, tell: (by: string) => void): void =>
  restoredIn(ydoc).observe(() => tell(restoredIn(ydoc).get('by')!))
