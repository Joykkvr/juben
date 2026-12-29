import type { Outline } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'

export interface Place {
  /** 在整份剧本里排第几。 */
  order: number
  /** 「A · 室内 · 第 3 镜」。说明文字没有名字，都叫「说明文字」。 */
  label: string
  /** 镜和格，光看名字就知道是哪一块。 */
  isNamed: boolean
  node: PMNode
}

/** 每个有编号的内容块现在在哪。找不到的就是已经删了。 */
export function placesOf(doc: PMNode, outline: Outline): Map<string, Place> {
  const labels = new Map<string, string>()
  for (const { id, title, shots } of outline.segments) {
    const name = title || '没有标题的格'
    if (id) labels.set(id, name)
    for (const shot of shots) labels.set(shot.id, `${name} · 第 ${shot.no} 镜`)
  }
  const places = new Map<string, Place>()
  doc.descendants((node) => {
    const id = node.attrs.id as string | null | undefined
    const label = labels.get(id ?? '')
    if (id) places.set(id, { order: places.size, label: label ?? '说明文字', isNamed: label !== undefined, node })
    return !node.isTextblock && node.type.name !== 'shot'
  })
  return places
}
