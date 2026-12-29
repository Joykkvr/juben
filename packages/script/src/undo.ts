import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { EDIT_ORIGIN } from './blocks.ts'
import { relocate } from './relocate.ts'

type Step = Y.UndoManager['undoStack'][number]

/** 停手不到这么久接着写的，算同一步。 */
const PAUSE_MS = 500

/** 搬走一块时，原来的那一份和新的那一份。 */
interface Moved {
  from: Y.ID
  to: Y.ID
}

function hasContent(type: Y.AbstractType<unknown>): boolean {
  for (let item = type._start; item !== null; item = item.right) if (!item.deleted && item.countable) return true
  return false
}

/**
 * 剧本的撤销管理器，在协作库自带的基础上多两条规则：
 *
 * 1. 撤销「新建镜」时，里面有别人写的字就保留这一镜。
 * 2. 移动自己处理：撤销时带着现在的内容搬回原来的空位，别人在移动之后改的字也保留。
 *    协作库的做法是删掉现在的、恢复移动前的，会丢掉别人的字。
 */
export class ScriptUndoManager extends Y.UndoManager {
  private readonly contentRoot: Y.XmlFragment
  private readonly moves = new WeakMap<Step, Moved[]>()
  /** 正在撤销的这一步新建过哪些内容。 */
  private created = new Set<unknown>()

  constructor(content: Y.XmlFragment) {
    super(content, {
      trackedOrigins: new Set<unknown>([ySyncPluginKey, EDIT_ORIGIN]),
      captureTimeout: PAUSE_MS,
      captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
    })
    this.contentRoot = content
    this.deleteFilter = (item) => this.mayDelete(item)
  }

  /** 开始拼音、选成字以后各叫一次：中间停多久都算同一步，不然撤销会退回到拼了一半的字母。 */
  compose(isComposing: boolean): void {
    if (isComposing && Date.now() - this.lastChange >= PAUSE_MS) this.stopCapturing()
    this.captureTimeout = isComposing ? Infinity : PAUSE_MS
  }

  /** 直接改协作数据，作为单独的一步，可以撤销。 */
  edit(work: (transaction: Y.Transaction) => void): void {
    this.stopCapturing()
    this.doc.transact(work, EDIT_ORIGIN)
    this.stopCapturing()
  }

  /**
   * 把内容块移到第 to 个之前（to 按移动前的顺序数，等于总数时表示移到最后），作为单独的一步，可以撤销。
   * 编号不变。没有实际移动时返回 false。
   */
  move(indexes: readonly number[], to: number): boolean {
    const blocks = (this.contentRoot.toArray() as Y.XmlElement[]).map((block) => block._item!)
    const from = [...new Set(indexes)].filter((i) => i in blocks).sort((a, b) => a - b)
    const target = Math.max(0, Math.min(to, blocks.length))
    if (from.length === 0) return false
    const [first, last] = [from[0]!, from.at(-1)!]
    if (last - first === from.length - 1 && target >= first && target <= last + 1) return false

    const moved: Moved[] = []
    this.edit((transaction) => {
      let left = target > 0 ? blocks[target - 1]! : null
      for (const index of from) {
        const block = blocks[index]!
        left = relocate(transaction, block, left, left ? left.right : this.contentRoot._start)
        moved.push({ from: block.id, to: left.id })
      }
    })
    this.moves.set(this.undoStack.at(-1)!, moved)
    return true
  }

  override undo(): Step | null {
    return this.step('undo')
  }

  override redo(): Step | null {
    return this.step('redo')
  }

  /** 已经没有东西可撤的一步（例如打的字后来被别人删了）就跳过，接着撤更早的一步。 */
  private step(direction: 'undo' | 'redo'): Step | null {
    const stack = direction === 'undo' ? this.undoStack : this.redoStack
    while (stack.length > 0) {
      const moved = this.moves.get(stack.at(-1)!)
      const done = moved ? this.moveBack(direction, stack, moved) : this.replay(direction, stack)
      if (done) return done
    }
    return null
  }

  /** 每一块都搬回原来那一份留下的空位。后来被别人移走或删掉的就不管了。 */
  private moveBack(direction: 'undo' | 'redo', stack: Step[], moved: Moved[]): Step | null {
    const step = stack.pop()!
    const back: Moved[] = []
    // 协作库自己撤销时也是这样标记的：靠它们记成「重做」的一步，编辑器也靠它们恢复光标。
    const flag = direction === 'undo' ? 'undoing' : 'redoing'
    this[flag] = true
    this.currStackItem = step
    try {
      this.doc.transact((transaction) => {
        for (const { from, to } of moved) {
          const block = this.current(to)
          if (!block) continue
          const gap = Y.getItemCleanStart(transaction, from)
          back.push({ from: block.id, to: relocate(transaction, block, gap.left, gap).id })
        }
      }, this)
    } finally {
      this[flag] = false
      this.currStackItem = null
    }
    if (back.length === 0) return null
    this.moves.set((direction === 'undo' ? this.redoStack : this.undoStack).at(-1)!, back)
    return step
  }

  /** 其他的一步交给协作库。一次只给它一步：它会自己接着撤更早的，而更早的可能是移动。 */
  private replay(direction: 'undo' | 'redo', stack: Step[]): Step | null {
    const older = stack.splice(0, stack.length - 1)
    this.created = this.createdIn(stack[0]!)
    try {
      return direction === 'undo' ? super.undo() : super.redo()
    } finally {
      stack.unshift(...older)
    }
  }

  /** 这一项现在是哪一份：移动、撤销、重做都会换成新的一份。已经删掉的返回 null。 */
  private current(id: Y.ID): Y.Item | null {
    let item: unknown = Y.getItem(this.doc.store, id)
    while (item instanceof Y.Item && item.redone !== null) item = Y.getItem(this.doc.store, item.redone)
    return item instanceof Y.Item && !item.deleted ? item : null
  }

  private createdIn({ insertions }: Step): Set<unknown> {
    const types = new Set<unknown>()
    for (const [client, ranges] of insertions.clients) {
      const items = this.doc.store.clients.get(client) ?? []
      for (const { clock, len } of ranges) {
        for (let i = Y.findIndexSS(items, clock); i < items.length && items[i]!.id.clock < clock + len; i += 1) {
          const content = this.current(items[i]!.id)?.content
          if (content instanceof Y.ContentType) types.add(content.type)
        }
      }
    }
    return types
  }

  /** 协作库先删里面的再删外面的，所以轮到外面这一层时，里面还剩下的就是别人写的。 */
  private mayDelete(item: Y.Item): boolean {
    if (item.parentSub !== null) return !this.created.has(item.parent)
    return !(item.content instanceof Y.ContentType) || !hasContent(item.content.type)
  }
}
