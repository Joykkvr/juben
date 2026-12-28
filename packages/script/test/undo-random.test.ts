import { expect, it } from 'vitest'
import * as Y from 'yjs'
import { contentOf, copyBlocks, removeBlocks, ScriptUndoManager, setOnBlocks } from '../src/index.ts'
import { blocks, edit, ids, newShot, peers, sample } from './peers.ts'
import { random } from './random.ts'

/**
 * 随机改很多步，中间穿插撤销和重做。固定种子，出错时按提示里的种子重现。
 * 每次打的字都不一样，这样才认得出是谁写的、哪一步写的。
 */
class Person {
  readonly undo: ScriptUndoManager
  private readonly doc: Y.Doc
  private readonly next: () => number
  private letter: number

  constructor(doc: Y.Doc, firstLetter: string, next: () => number) {
    this.doc = doc
    // 不固定的话，同一个种子每次跑出来的先后可能不一样。
    doc.clientID = firstLetter.codePointAt(0)!
    this.undo = new ScriptUndoManager(contentOf(doc))
    this.letter = firstLetter.codePointAt(0)!
    this.next = next
  }

  private int(max: number) {
    return Math.floor(this.next() * max)
  }

  /** 随便改一处。返回新打的字。 */
  change(kinds: readonly string[]): string {
    const content = contentOf(this.doc)
    const texts = [...content.createTreeWalker((type) => type instanceof Y.XmlText)] as Y.XmlText[]
    const text = texts[this.int(texts.length)]!
    const at = this.int(content.length)
    const from = this.int(text.length)
    const length = Math.min(1 + this.int(3), text.length - from)
    let typed = ''
    this.undo.stopCapturing()
    switch (kinds[this.int(kinds.length)]) {
      case '打字':
        typed = String.fromCodePoint(this.letter++)
        edit(this.doc, () => text.insert(this.int(text.length + 1), typed))
        break
      case '删字':
        if (length > 0) edit(this.doc, () => text.delete(from, length))
        break
      case '加粗':
        if (length > 0) edit(this.doc, () => text.format(from, length, { bold: this.next() < 0.6 ? {} : null }))
        break
      case '移动':
        this.undo.move([at, this.int(content.length)], this.int(content.length + 1))
        break
      case '复制':
        this.undo.edit(() => copyBlocks(content, [at], at + 1))
        break
      case '新建':
        this.undo.edit(() => content.insert(at, [newShot(`新${this.letter++}`)]))
        break
      case '删除':
        if (content.length > 1) this.undo.edit(() => removeBlocks(content, [at]))
        break
      case '改时长':
        this.undo.edit(() => setOnBlocks(content, [at], 'seconds', 1 + this.int(99)))
    }
    this.undo.stopCapturing()
    return typed
  }
}

const read = (doc: Y.Doc) => contentOf(doc).toString()

function reopened(doc: Y.Doc): string {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  return read(copy)
}

/** 哪些字变少了。复制会让同一个字有好几份，所以要数个数。 */
function fewer(before: string, after: string): string[] {
  const [was, is] = [before, after].map((text) => {
    const counts = new Map<string, number>()
    for (const letter of text) counts.set(letter, (counts.get(letter) ?? 0) + 1)
    return counts
  })
  return [...was!.keys()].filter((letter) => (is!.get(letter) ?? 0) < was!.get(letter)!)
}

it('一个人随便改：撤销一步就回到改之前的样子，重做一步就回到改之后的样子', () => {
  for (let seed = 1; seed <= 250; seed += 1) {
    const next = random(seed)
    const doc = peers(sample()).a
    const me = new Person(doc, 'A', next)
    const past: string[] = []
    const future: string[] = []
    let now = read(doc)
    for (let step = 0; step < 40; step += 1) {
      const dice = next()
      if (dice < 0.3 && past.length > 0) {
        me.undo.undo()
        future.push(now)
        now = past.pop()!
      } else if (dice < 0.4 && future.length > 0) {
        me.undo.redo()
        past.push(now)
        now = future.pop()!
      } else {
        const steps = me.undo.undoStack.length
        me.change(['打字', '打字', '打字', '删字', '加粗', '移动', '移动', '复制', '新建', '删除', '改时长'])
        if (me.undo.undoStack.length > steps) {
          past.push(now)
          future.length = 0
        }
        now = read(doc)
      }
      expect(read(doc), `种子 ${seed} 第 ${step} 步`).toBe(now)
      expect(reopened(doc), `种子 ${seed} 第 ${step} 步以后重新打开`).toBe(now)
    }
  }
})

it('两个人一起改：一个人撤销和重做，另一个人的字都在，也不会多出一份', () => {
  for (let seed = 1; seed <= 250; seed += 1) {
    const next = random(seed)
    const { a, b } = peers(sample())
    const [me, other] = [new Person(a, 'Ā', next), new Person(b, 'ぁ', next)]
    /** 对方写的、两个人都没有动手删过的字。 */
    const theirs = new Set<string>()
    /** 对方删过的字。他撤销以后又会出现，但那算他写的，我撤不掉。 */
    const cutByOther = new Set<string>()
    const mine: string[] = []
    for (let step = 0; step < 60; step += 1) {
      const dice = next()
      const before = read(a)
      if (step < 40 && dice > 0.7) {
        if (dice > 0.95) other.undo.undo()
        else theirs.add(other.change(['打字', '打字', '删字', '加粗', '改时长']))
        for (const letter of fewer(before, read(a))) {
          cutByOther.add(letter)
          theirs.delete(letter)
        }
      } else if (step >= 40 || dice < 0.25) me.undo.undo()
      else if (dice < 0.35) me.undo.redo()
      else {
        mine.push(me.change(['打字', '打字', '删字', '加粗', '移动', '移动', '复制', '新建', '删除', '改时长']))
        for (const letter of fewer(before, read(a))) theirs.delete(letter)
      }
      const where = `种子 ${seed} 第 ${step} 步`
      expect(read(b), `${where}：两边`).toBe(read(a))
      expect(reopened(a), `${where}：重新打开`).toBe(read(a))
      expect(new Set(ids(a)).size, `${where}：编号`).toBe(blocks(a).length)
      expect([...theirs].filter((letter) => !read(a).includes(letter)).join(''), `${where}：少了对方的字`).toBe('')
    }
    while (me.undo.undo());
    const left = mine.filter((letter) => letter && !cutByOther.has(letter) && read(a).includes(letter))
    expect(left.join(''), `种子 ${seed}：全部撤销以后还剩下自己的字`).toBe('')
  }
})
