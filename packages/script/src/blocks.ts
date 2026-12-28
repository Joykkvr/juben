import * as Y from 'yjs'
import { renewIds } from './ydoc.ts'

/**
 * 移动、批量修改、批量删除都直接改协作数据，不经过编辑器。
 * 编辑器是拿新旧两份文档从两头往中间比对，一次改好几处时，它可能把第 2 镜的内容改写成第 3 镜，
 * 正在第 3 镜打字的人就写到别处去了。
 *
 * 下面的 indexes 都是内容块在整份剧本里的顺序，从 0 数起。
 */

/** 直接修改的来源标记。撤销管理器靠它知道这次改动是自己做的。 */
export const EDIT_ORIGIN = 'juben:edit'

const inOrder = (content: Y.XmlFragment, indexes: readonly number[]): number[] =>
  [...new Set(indexes)].filter((i) => i >= 0 && i < content.length).sort((a, b) => a - b)

/**
 * 把内容块移到第 to 个之前（to 按移动前的顺序数，等于总数时表示移到最后）。编号不变。
 * 返回新位置上的内容块；没有实际移动时返回 null。
 */
export function moveBlocks(content: Y.XmlFragment, indexes: readonly number[], to: number): Y.XmlElement[] | null {
  const from = inOrder(content, indexes)
  const target = Math.max(0, Math.min(to, content.length))
  if (from.length === 0) return null
  const first = from[0]!
  const last = from.at(-1)!
  const staysPut = last - first === from.length - 1 && target >= first && target <= last + 1
  if (staysPut) return null

  const copies = from.map((i) => (content.get(i) as Y.XmlElement).clone())
  content.doc!.transact(() => {
    content.insert(target, copies)
    for (const i of from.reverse()) content.delete(i < target ? i : i + copies.length, 1)
  }, EDIT_ORIGIN)
  return copies
}

/** 复制内容块，放到第 to 个之前。复制出来的都换新编号。 */
export function copyBlocks(content: Y.XmlFragment, indexes: readonly number[], to: number): Y.XmlElement[] {
  const copies = inOrder(content, indexes).map((i) => (content.get(i) as Y.XmlElement).clone())
  content.doc!.transact(() => {
    content.insert(Math.max(0, Math.min(to, content.length)), copies)
    renewIds(copies)
  }, EDIT_ORIGIN)
  return copies
}

/** 删除内容块。全删光时留一个空段落，否则每个窗口都会各补一个。 */
export function removeBlocks(content: Y.XmlFragment, indexes: readonly number[]): void {
  content.doc!.transact(() => {
    for (const i of inOrder(content, indexes).reverse()) content.delete(i, 1)
    if (content.length === 0) {
      const paragraph = new Y.XmlElement('paragraph')
      content.insert(0, [paragraph])
      renewIds([paragraph])
    }
  }, EDIT_ORIGIN)
}

/** 给几镜设同一个值，null 表示清空。 */
export function setOnBlocks(
  content: Y.XmlFragment,
  indexes: readonly number[],
  name: 'size' | 'seconds',
  value: string | number | null,
): void {
  content.doc!.transact(() => {
    for (const i of inOrder(content, indexes)) {
      const block = content.get(i) as Y.XmlElement<Record<string, string | number>>
      if (value === null) block.removeAttribute(name)
      else block.setAttribute(name, value)
    }
  }, EDIT_ORIGIN)
}

/** 一镜里每张参考图排在第几个。图片和文字混在一起放，所以要先找出来。 */
const imageSlots = (shot: Y.XmlElement): number[] =>
  shot.toArray().flatMap((child, i) => (child instanceof Y.XmlElement && child.nodeName === 'shotImage' ? [i] : []))

/** 放进参考图，成为第 at 张（从 0 数起，不填就放最后）。这一镜已经有的图不重复放。 */
export function addImages(content: Y.XmlFragment, index: number, assetIds: readonly string[], at = Infinity): void {
  const shot = content.get(index) as Y.XmlElement
  content.doc!.transact(() => {
    const slots = imageSlots(shot)
    const existing = new Set(slots.map((slot) => (shot.get(slot) as Y.XmlElement).getAttribute('assetId')))
    const images = [...new Set(assetIds)]
      .filter((id) => !existing.has(id))
      .map((id) => {
        const image = new Y.XmlElement('shotImage')
        image.setAttribute('assetId', id)
        return image
      })
    shot.insert(slots[at] ?? shot.length, images)
  }, EDIT_ORIGIN)
}

/** 拿掉这一镜的某张参考图。 */
export function removeImage(content: Y.XmlFragment, index: number, assetId: string): void {
  const shot = content.get(index) as Y.XmlElement
  content.doc!.transact(() => {
    for (const slot of imageSlots(shot).reverse()) {
      if ((shot.get(slot) as Y.XmlElement).getAttribute('assetId') === assetId) shot.delete(slot, 1)
    }
  }, EDIT_ORIGIN)
}
