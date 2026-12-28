import * as Y from 'yjs'

/**
 * 把一块搬到 left 和 right 之间：逐项复制一份，再删掉原来的。文字、格式、编号都不变。
 *
 * 旧的每一项都用 redone 记住自己换成了哪一项，协作库撤销「删除」时也是这样恢复和记录的。
 * 所以搬走以后，之前在这一块里打的字、改的景别照样能撤销，自己的光标也能跟过去。
 * 这个记录只在自己的窗口里有，不会发给别人。
 */
export function relocate(transaction: Y.Transaction, block: Y.Item, left: Y.Item | null, right: Y.Item | null): Y.Item {
  const parent = block.parent as Y.AbstractType<unknown>
  const copy = copyItem(transaction, block, parent, left, right)
  block.delete(transaction)
  // 协作库会记住最近查过的位置，直接插入以后就不准了。
  if (parent._searchMarker) parent._searchMarker.length = 0
  return copy
}

function copyItem(
  transaction: Y.Transaction,
  item: Y.Item,
  parent: Y.AbstractType<unknown>,
  left: Y.Item | null,
  right: Y.Item | null,
): Y.Item {
  const { clientID, store } = transaction.doc
  const id = Y.createID(clientID, Y.getState(store, clientID))
  const content = item.content.copy()
  const copy = new Y.Item(id, left, left && left.lastId, right, right && right.id, parent, item.parentSub, content)
  copy.integrate(transaction, 0)
  item.redone = id
  if (item.content instanceof Y.ContentType && content instanceof Y.ContentType) {
    let last: Y.Item | null = null
    for (let child = item.content.type._start; child !== null; child = child.right) {
      if (!child.deleted) last = copyItem(transaction, child, content.type, last, null)
    }
    for (const attribute of item.content.type._map.values()) {
      if (!attribute.deleted) copyItem(transaction, attribute, content.type, null, null)
    }
  }
  return copy
}
