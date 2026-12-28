import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { EDIT_ORIGIN, moveBlocks } from './blocks.ts'

interface MovedBlock {
  element: Y.XmlElement
  /** 刚移动完时的内容，用来判断后来有没有被别人改过。 */
  content: string
  /** 撤销时放回到谁的前面，null 表示最后。 */
  before: Y.XmlElement | null
}

const isGone = (type: { _item: Y.Item | null }) => type._item === null || type._item.deleted

/** 用自己的编号或里面第一个段落的编号认内容块。分隔线没有编号，返回空。 */
function keyOf(element: Y.XmlElement): string | undefined {
  const own = element.getAttribute('id')
  if (own) return own
  for (const child of element.toArray()) {
    const key = child instanceof Y.XmlElement ? keyOf(child) : undefined
    if (key) return key
  }
  return undefined
}

/** 里面有没有别人写的、还没删掉的内容。 */
function hasForeignContent(type: { _start: Y.Item | null }, self: number): boolean {
  for (let item = type._start; item !== null; item = item.right) {
    if (item.deleted || !item.countable) continue
    if (item.id.client !== self) return true
    if (item.content instanceof Y.ContentType && hasForeignContent(item.content.type, self)) return true
  }
  return false
}

/**
 * 剧本的撤销管理器，在协作库自带的基础上多两条规则：
 *
 * 1. 撤销「新建镜」时，里面已经有别人写的字就保留这一镜。
 * 2. 撤销移动时，别人在移动之后改的字也保留。协作库的做法是删掉现在的、恢复移动前的，
 *    会丢掉别人的字；所以内容变过就带着现在的内容再移回去。
 */
export class ScriptUndoManager extends Y.UndoManager {
  private readonly moves = new WeakMap<object, MovedBlock[]>()
  private replaying: { stack: unknown[]; steps: { insertions: Parameters<typeof Y.isDeleted>[0] }[] } | null = null
  private readonly contentRoot: Y.XmlFragment

  constructor(content: Y.XmlFragment) {
    let filter: (item: Y.Item) => boolean = () => true
    super(content, {
      trackedOrigins: new Set<unknown>([ySyncPluginKey, EDIT_ORIGIN]),
      deleteFilter: (item) => filter(item),
      captureTransaction: (transaction) => transaction.meta.get('addToHistory') !== false,
    })
    this.contentRoot = content
    filter = (item) => this.mayDelete(item)
  }

  /** 直接改协作数据，作为单独的一步，可以撤销。 */
  edit(work: () => void): void {
    this.stopCapturing()
    this.doc.transact(work, EDIT_ORIGIN)
    this.stopCapturing()
  }

  /** 移动内容块，作为单独的一步，可以撤销。参数同 moveBlocks。 */
  move(indexes: readonly number[], to: number): boolean {
    const order = this.contentRoot.toArray() as Y.XmlElement[]
    const from = [...new Set(indexes)].sort((a, b) => a - b)
    this.stopCapturing()
    const copies = moveBlocks(this.contentRoot, from, to)
    if (!copies) return false
    this.stopCapturing()
    const replaced = new Map(from.map((index, i) => [order[index]!, copies[i]!]))
    this.remember(this.undoStack, copies, (_, i) => {
      const next = order[from[i]! + 1]
      return next ? (replaced.get(next) ?? next) : null
    })
    return true
  }

  override undo() {
    return this.step('undo')
  }

  override redo() {
    return this.step('redo')
  }

  private step(direction: 'undo' | 'redo') {
    const [stack, opposite] = direction === 'undo' ? [this.undoStack, this.redoStack] : [this.redoStack, this.undoStack]
    const replay = () => (direction === 'undo' ? super.undo() : super.redo())

    const step = stack.at(-1)
    const moved = step && this.moves.get(step)
    if (!moved) return this.guarded(stack, replay)

    // 后来被别人移走或删掉了：这一步已经没有意义，直接丢弃。
    if (moved.some(({ element }) => isGone(element))) {
      stack.pop()
      return null
    }
    const order = this.contentRoot.toArray() as Y.XmlElement[]
    const from = moved.map(({ element }) => order.indexOf(element))
    const untouched = moved.every(({ element, content }) => element.toString() === content)

    let result: ReturnType<typeof replay>
    let copies: (Y.XmlElement | undefined)[]
    if (untouched) {
      const keys = moved.map(({ element }) => keyOf(element))
      result = this.guarded(stack, replay)
      const current = new Map((this.contentRoot.toArray() as Y.XmlElement[]).map((block) => [keyOf(block), block]))
      copies = keys.map((key) => (key ? current.get(key) : undefined))
    } else {
      result = stack.pop()!
      const flag = direction === 'undo' ? 'undoing' : 'redoing'
      this[flag] = true
      try {
        copies = this.putBack(moved)
      } finally {
        this[flag] = false
      }
    }
    if (copies.every((copy) => copy !== undefined)) {
      const replaced = new Map(moved.map(({ element }, i) => [element, copies[i]!]))
      this.remember(opposite, copies, (_, i) => {
        const next = order[from[i]! + 1]
        return next ? (replaced.get(next) ?? next) : null
      })
    }
    return result
  }

  /** 从后往前逐个放回原位，这样「放到谁前面」的那个块已经就位。 */
  private putBack(moved: MovedBlock[]): Y.XmlElement[] {
    const placed = new Map<Y.XmlElement, Y.XmlElement>()
    this.doc.transact(() => {
      for (const { element, before } of [...moved].reverse()) {
        const order = this.contentRoot.toArray() as Y.XmlElement[]
        const anchor = before && (placed.get(before) ?? before)
        const to = anchor && !isGone(anchor) ? order.indexOf(anchor) : order.length
        const copy = moveBlocks(this.contentRoot, [order.indexOf(element)], to)
        placed.set(element, copy ? copy[0]! : element)
      }
    }, EDIT_ORIGIN)
    return moved.map(({ element }) => placed.get(element)!)
  }

  private remember(
    stack: object[],
    elements: Y.XmlElement[],
    beforeOf: (element: Y.XmlElement, index: number) => Y.XmlElement | null,
  ) {
    const step = stack.at(-1)
    if (!step) return
    this.moves.set(
      step,
      elements.map((element, index) => ({ element, content: element.toString(), before: beforeOf(element, index) })),
    )
  }

  private guarded<T>(stack: typeof this.undoStack, replay: () => T): T {
    this.replaying = { stack, steps: [...stack] }
    try {
      return replay()
    } finally {
      this.replaying = null
    }
  }

  private mayDelete(item: Y.Item): boolean {
    // 属性挂在 parent 上，节点和文字是 content 本身。
    const owner =
      item.parentSub !== null ? item.parent : item.content instanceof Y.ContentType ? item.content.type : null
    if (!(owner instanceof Y.AbstractType) || owner._item === null || !this.replaying) return true
    // 协作库先把这一步从栈里取出来，再逐项问能不能删，所以它的位置正好是现在的栈长。
    const step = this.replaying.steps[this.replaying.stack.length]
    const createdHere = step !== undefined && Y.isDeleted(step.insertions, owner._item.id)
    return !createdHere || !hasForeignContent(owner, this.doc.clientID)
  }
}
