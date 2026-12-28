import type { Person } from '@juben/contract'
import { addImages, contentOf, copyBlocks, removeBlocks, removeImage, setOnBlocks } from '@juben/script'
import type { ShotSize } from '@juben/script'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { ScriptSession } from '../session.ts'
import { blocksOf, posOf } from './blocks.ts'
import { createShot, segmentToHeading } from './commands.ts'

/**
 * 对整镜、整格的操作。移动、复制、删除、批量修改都直接改协作数据（原因见 packages/script 的 blocks.ts），
 * 编辑器随后按新的数据刷新。断线或只读时什么都不做：菜单可能是断线前打开的。
 */
export class Actions {
  private readonly view: EditorView
  private readonly session: ScriptSession
  private readonly onBlocked: (names: string[]) => void

  constructor(view: EditorView, session: ScriptSession, onBlocked: (names: string[]) => void) {
    this.view = view
    this.session = session
    this.onBlocked = onBlocked
  }

  private get content() {
    return contentOf(this.session.doc)
  }

  /** 这些编号在整份剧本里排第几。 */
  indexesOf(ids: Iterable<string>): number[] {
    const wanted = new Set(ids)
    const found: number[] = []
    this.view.state.doc.forEach((node, _pos, index) => {
      if (wanted.has(String(node.attrs.id))) found.push(index)
    })
    return found
  }

  /** 一格包含标题和到下一格之前的所有内容。 */
  segmentIndexes(id: string): number[] {
    const { doc } = this.view.state
    const [first] = this.indexesOf([id])
    if (first === undefined) return []
    let end = first + 1
    while (end < doc.childCount && doc.child(end).type.name !== 'segment') end += 1
    return Array.from({ length: end - first }, (_, i) => first + i)
  }

  /** 里面有别人正在写的内容时不能移动和删除，提示是谁。 */
  private isFree(indexes: number[]): boolean {
    if (indexes.length === 0 || !this.view.editable) return false
    const { writers } = blocksOf(this.view.state)
    const busy = new Set<Person>()
    for (const index of indexes) {
      const block = this.view.state.doc.child(index)
      const check = (id: unknown) => {
        const writer = writers.get(String(id))
        if (writer) busy.add(writer)
      }
      check(block.attrs.id)
      block.descendants((node) => check(node.attrs.id))
    }
    if (busy.size > 0) this.onBlocked([...busy].map(({ name }) => name))
    return busy.size === 0
  }

  /** 移动后光标还留在原来那个字旁边。 */
  private keepCursor(run: () => void): void {
    const { $anchor, $head } = this.view.state.selection
    const id = $head.depth > 0 ? ($head.node(1).attrs.id as string | null) : null
    const offsets =
      id && $anchor.sameParent($head) ? [$anchor.pos - $head.before(1), $head.pos - $head.before(1)] : null
    run()
    if (!offsets) return
    const { doc, tr } = this.view.state
    doc.forEach((node, pos) => {
      if (node.attrs.id !== id) return
      const [anchor, head] = offsets.map((offset) => Math.min(pos + offset, pos + node.nodeSize - 1))
      this.view.dispatch(tr.setSelection(TextSelection.between(doc.resolve(anchor!), doc.resolve(head!))))
    })
  }

  /** 放到第 to 个内容块之前。 */
  moveTo(indexes: number[], to: number): void {
    if (this.isFree(indexes)) this.keepCursor(() => this.session.undo.move(indexes, to))
  }

  /** 上移或下移一个位置。越过格标题就到了别的格。 */
  shift(id: string, direction: 1 | -1): void {
    const [index] = this.indexesOf([id])
    if (index !== undefined) this.moveTo([index], direction === 1 ? index + 2 : index - 1)
  }

  shiftSegment(id: string, direction: 1 | -1): void {
    const indexes = this.segmentIndexes(id)
    const { doc } = this.view.state
    const starts: number[] = []
    doc.forEach((node, _pos, index) => {
      if (node.type.name === 'segment') starts.push(index)
    })
    const here = starts.indexOf(indexes[0]!)
    // 往下移：放到下一格的后面，也就是再下一格的前面。
    const to =
      direction === -1 ? starts[here - 1] : here + 1 < starts.length ? (starts[here + 2] ?? doc.childCount) : undefined
    if (to !== undefined) this.moveTo(indexes, to)
  }

  moveToSegment(ids: Iterable<string>, segmentId: string): void {
    this.moveTo(this.indexesOf(ids), this.segmentIndexes(segmentId).at(-1)! + 1)
  }

  private edit(work: () => void): void {
    if (this.view.editable) this.session.undo.edit(work)
  }

  duplicate(indexes: number[]): void {
    if (indexes.length > 0) this.edit(() => copyBlocks(this.content, indexes, indexes.at(-1)! + 1))
  }

  remove(indexes: number[]): boolean {
    if (!this.isFree(indexes)) return false
    this.edit(() => removeBlocks(this.content, indexes))
    return true
  }

  setSize(ids: Iterable<string>, size: ShotSize | null): void {
    this.edit(() => setOnBlocks(this.content, this.indexesOf(ids), 'size', size))
  }

  addImages(shotId: string, assetIds: string[]): void {
    const [index] = this.indexesOf([shotId])
    if (index !== undefined) this.edit(() => addImages(this.content, index, assetIds))
  }

  removeImage(shotId: string, assetId: string): void {
    const [index] = this.indexesOf([shotId])
    if (index !== undefined) this.edit(() => removeImage(this.content, index, assetId))
  }

  /** 让这张图排到第 at 张。 */
  moveImage(shotId: string, assetId: string, at: number): void {
    const [index] = this.indexesOf([shotId])
    if (index === undefined) return
    this.edit(() => {
      removeImage(this.content, index, assetId)
      addImages(this.content, index, [assetId], at)
    })
  }

  addShotAfter(id: string): void {
    const pos = posOf(this.view.state.doc, id)
    if (pos === null || !this.view.editable) return
    const { state } = this.view
    const at = pos + state.doc.nodeAt(pos)!.nodeSize
    const tr = state.tr.insert(at, createShot(state.schema))
    this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView())
    this.view.focus()
  }

  /** 取消这一格：标题变回普通标题，里面的镜并到上一格。 */
  ungroup(id: string): void {
    const pos = posOf(this.view.state.doc, id)
    if (pos !== null && this.view.editable) this.view.dispatch(segmentToHeading(this.view.state, pos))
  }
}
