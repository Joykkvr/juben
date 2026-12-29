import { namesOf } from '@juben/script'
import type { Outline } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import { wholeQuote } from './editor/quotes.ts'

export interface Place {
  /** 在整份剧本里排第几。 */
  order: number
  /** 「A · 室内 · 第 3 镜」。说明文字没有名字，都叫「说明文字」。 */
  label: string
  /** 镜和格，光看名字就知道是哪一块。 */
  isNamed: boolean
  node: PMNode
}

/** 名字已经说清是哪里的，引用整块现在的文字就是再写一遍，不用显示。 */
export const knownQuote = (place: Place | undefined): string | null => (place?.isNamed ? wholeQuote(place.node) : null)

/** 每个有编号的内容块现在在哪。找不到的就是已经删了。 */
export function placesOf(doc: PMNode, outline: Outline): Map<string, Place> {
  const names = namesOf(outline)
  const places = new Map<string, Place>()
  doc.descendants((node, pos) => {
    const id = node.attrs.id as string | null | undefined
    const name = names.get(pos)
    if (id) places.set(id, { order: places.size, label: name ?? '说明文字', isNamed: name !== undefined, node })
    return !node.isTextblock && node.type.name !== 'shot'
  })
  return places
}
