import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { contentOf, createScriptDoc, removeBlocks, ScriptUndoManager, setOnBlocks } from '../src/index.ts'
import { docJSON, p, segment, shot } from './build.ts'
import { blocks, byId, edit, ids, newShot, peers, sample, textAt, type } from './peers.ts'

const managerOf = (doc: Y.Doc) => new ScriptUndoManager(contentOf(doc))
const words = (doc: Y.Doc, id: string) => String(textAt(doc, id))
const START = ['A', 's1', 's2', 's3', 'B', 's4']

/** 存下来再打开，内容应该和窗口里的一样。 */
function reopened(doc: Y.Doc): string {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  return contentOf(copy).toString()
}

describe('拼音', () => {
  /** 像输入法那样，把末尾刚拼的几个字母换成 next。 */
  const spell = (doc: Y.Doc, before: number, next: string) =>
    edit(doc, () => {
      const text = textAt(doc, 's1')
      text.delete(text.length - before, before)
      text.insert(text.length, next)
    })
  /** 装作离上次改动已经过了这么久。 */
  const wait = (manager: ScriptUndoManager, ms: number) => (manager.lastChange -= ms)

  it('停多久才选字都算一步，撤销不会露出拼了一半的字母', () => {
    const ydoc = sample()
    const manager = managerOf(ydoc)
    type(ydoc, () => textAt(ydoc, 's1'), '写')
    wait(manager, 600)
    manager.compose(true)
    spell(ydoc, 0, 'h')
    wait(manager, 5_000)
    spell(ydoc, 1, 'hong')
    wait(manager, 5_000)
    spell(ydoc, 4, '红')
    manager.compose(false)
    wait(manager, 600)
    type(ydoc, () => textAt(ydoc, 's1'), '了')
    const steps = []
    for (const step of ['undo', 'undo', 'undo', 'redo', 'redo', 'redo'] as const) {
      manager[step]()
      steps.push(words(ydoc, 's1'))
    }
    expect(steps).toEqual(['一写红', '一写', '一', '一写', '一写红', '一写红了'])
  })

  it('不停手接着拼的，和前面打的字算同一步', () => {
    const ydoc = sample()
    const manager = managerOf(ydoc)
    type(ydoc, () => textAt(ydoc, 's1'), '写')
    manager.compose(true)
    spell(ydoc, 0, 'hong')
    wait(manager, 5_000)
    spell(ydoc, 4, '红')
    manager.compose(false)
    manager.undo()
    expect(words(ydoc, 's1')).toBe('一')
  })
})

describe('移动', () => {
  it('移到别的格，编号、属性、文字都不变', () => {
    const ydoc = sample()
    managerOf(ydoc).move([2], 6)
    expect(ids(ydoc)).toEqual(['A', 's1', 's3', 'B', 's4', 's2'])
    const moved = byId(ydoc, 's2')
    expect([moved.getAttribute('size'), words(ydoc, 's2')]).toEqual(['中景', '二'])
    expect(moved.getAttribute('seconds')).toBe(4)
  })

  it('格式原样带过去', () => {
    const { a, b } = peers(sample())
    edit(a, () => textAt(a, 's1').applyDelta([{ insert: '粗', attributes: { bold: {} } }, { insert: '斜' }]))
    const before = byId(a, 's1').toString()
    expect(before).toContain('<bold>粗</bold>')
    managerOf(a).move([1], 6)
    expect([byId(a, 's1').toString(), byId(b, 's1').toString()]).toEqual([before, before])
  })

  it('多选一起移，保持原来的先后', () => {
    const ydoc = sample()
    managerOf(ydoc).move([5, 1], 3)
    expect(ids(ydoc)).toEqual(['A', 's2', 's1', 's4', 's3', 'B'])
  })

  it('放回原处不算移动，也不多出一步撤销', () => {
    const manager = managerOf(sample())
    expect([manager.move([1, 2], 1), manager.move([1, 2], 3), manager.move([], 0)]).toEqual([false, false, false])
    expect(manager.canUndo()).toBe(false)
  })

  it('一人移第 2 镜，另一人在第 3 镜打字，字仍在第 3 镜', () => {
    const { a, b, offline } = peers(sample())
    const third = textAt(b, 's3')
    offline(() => {
      managerOf(a).move([2], 1)
      type(b, () => third, '继续写')
    })
    expect(ids(a)).toEqual(['A', 's2', 's1', 's3', 'B', 's4'])
    expect([words(a, 's3'), words(b, 's3')]).toEqual(['三继续写', '三继续写'])
  })
})

describe('撤销移动', () => {
  it('可以反复撤销和重做', () => {
    const ydoc = sample()
    const manager = managerOf(ydoc)
    manager.move([1, 2], 6)
    const after = ['A', 's3', 'B', 's4', 's1', 's2']
    expect(ids(ydoc)).toEqual(after)
    for (let round = 0; round < 3; round += 1) {
      manager.undo()
      expect(ids(ydoc)).toEqual(START)
      manager.redo()
      expect(ids(ydoc)).toEqual(after)
    }
  })

  it('同一镜连着移两次，一步一步撤回最开始，再一步一步重做', () => {
    const ydoc = sample()
    const manager = managerOf(ydoc)
    const orders = [ids(ydoc)]
    for (const [from, to] of [
      [2, 6],
      [5, 0],
      [0, 4],
    ] as const) {
      manager.move([from], to)
      orders.push(ids(ydoc))
    }
    for (const order of orders.slice(0, -1).reverse()) {
      manager.undo()
      expect(ids(ydoc)).toEqual(order)
    }
    for (const order of orders.slice(1)) {
      manager.redo()
      expect(ids(ydoc)).toEqual(order)
    }
  })

  it('说明文字夹在镜之间也能一起移动', () => {
    const ydoc = createScriptDoc(
      docJSON(
        segment('A', 'A'),
        shot({ id: 's1' }),
        { type: 'bulletList', content: [{ type: 'listItem', content: [p('项')] }] },
        segment('B', 'B'),
      ),
    )
    const manager = managerOf(ydoc)
    const names = () => blocks(ydoc).map((block) => block.nodeName)
    manager.move([0, 1, 2], 4)
    expect(names()).toEqual(['segment', 'segment', 'shot', 'bulletList'])
    manager.undo()
    expect(names()).toEqual(['segment', 'shot', 'bulletList', 'segment'])
    manager.redo()
    expect(names()).toEqual(['segment', 'segment', 'shot', 'bulletList'])
  })

  it('移动后别人改了字：镜回到原处，别人的字还在，重做也不丢', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    manager.move([2], 6)
    type(b, () => textAt(b, 's2'), '，别人补的')
    manager.undo()
    expect(ids(a)).toEqual(START)
    expect([words(a, 's2'), words(b, 's2')]).toEqual(['二，别人补的', '二，别人补的'])
    type(b, () => textAt(b, 's2'), '，又补')
    manager.redo()
    expect(ids(b)).toEqual(['A', 's1', 's3', 'B', 's4', 's2'])
    expect(words(b, 's2')).toBe('二，别人补的，又补')
  })

  it('移动后别人改了字：再往前撤，自己移动之前打的字也能撤', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    type(a, () => textAt(a, 's2'), '，我写的')
    manager.move([2], 6)
    type(b, () => textAt(b, 's2'), '，别人补的')
    manager.undo()
    manager.undo()
    expect(ids(b)).toEqual(START)
    expect(words(b, 's2')).toBe('二，别人补的')
  })

  it('移动后别人删了字又撤回来：不会变成两份', () => {
    const { a, b } = peers(sample())
    const [manager, other] = [managerOf(a), managerOf(b)]
    manager.move([2], 6)
    edit(b, () => textAt(b, 's2').delete(0, 1))
    other.undo()
    manager.undo()
    expect(ids(a)).toEqual(START)
    expect(words(a, 's2')).toBe('二')
  })

  it('移动后又被别人移走：撤销不起作用，也不会变成两份', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    manager.move([2], 6)
    managerOf(b).move([5], 0)
    expect(manager.undo()).toBeNull()
    expect(ids(a)).toEqual(['s2', 'A', 's1', 's3', 'B', 's4'])
  })

  it('一起移动的两镜被别人删了一镜：另一镜照样搬回去', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    manager.move([1, 2], 6)
    removeBlocks(contentOf(b), [5])
    manager.undo()
    expect(ids(a)).toEqual(['A', 's1', 's3', 'B', 's4'])
  })

  it('原来挨着的几镜都被别人删了：还是回到原来的位置', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    manager.move([2], 0)
    removeBlocks(contentOf(b), [2, 3])
    expect(ids(b)).toEqual(['s2', 'A', 'B', 's4'])
    manager.undo()
    expect(ids(a)).toEqual(['A', 's2', 'B', 's4'])
  })
})

describe('撤销不影响别人写的内容', () => {
  it('只撤自己的字', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    type(a, () => textAt(a, 's1'), '我写的')
    type(b, () => textAt(b, 's1'), '别人写的')
    manager.undo()
    expect(words(b, 's1')).toBe('一别人写的')
  })

  it('新建镜：没人写就删掉，有别人写的字就保留，编号还在', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    edit(a, () => contentOf(a).insert(1, [newShot('x')]))
    manager.undo()
    expect(ids(a)).not.toContain('x')

    manager.redo()
    type(b, () => textAt(b, 'x'), '别人写的')
    manager.undo()
    expect(ids(b)).toContain('x')
    expect(words(b, 'x')).toBe('别人写的')
  })

  it.each([
    ['移动过', (manager: ScriptUndoManager) => manager.move([1], 6)],
    [
      '删掉又撤回来过',
      (manager: ScriptUndoManager) => manager.edit(() => removeBlocks(manager.scope[0] as Y.XmlFragment, [1])),
    ],
  ])('新建镜有别人写的字，自己又%s：全部撤销以后这一镜和字都在', (_, change) => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    edit(a, () => contentOf(a).insert(1, [newShot('x')]))
    manager.stopCapturing()
    type(b, () => textAt(b, 'x'), '别人写的')
    change(manager)
    manager.undo()
    expect(ids(a)).toEqual(['A', 'x', ...START.slice(1)])
    expect(manager.undo()).toBeNull()
    expect(ids(b)).toEqual(['A', 'x', ...START.slice(1)])
    expect(words(b, 'x')).toBe('别人写的')
  })

  it('别人写过字的镜，自己改的景别照样能撤销', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    edit(a, () => contentOf(a).insert(1, [newShot('x')]))
    manager.stopCapturing()
    type(b, () => textAt(b, 'x'), '别人写的')
    edit(a, () => byId(a, 'x').setAttribute('size', '特写'))
    manager.undo()
    expect(byId(a, 'x').getAttribute('size')).toBeUndefined()
    expect(ids(a)).toContain('x')
  })

  it('刚改的时长被别人改掉了：跳过这一步去撤前面的移动，别人的时长和字都还在', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    manager.move([2], 6)
    manager.edit(() => setOnBlocks(contentOf(a), [5], 'seconds', 8))
    setOnBlocks(contentOf(b), [5], 'seconds', 9)
    type(b, () => textAt(b, 's2'), '，别人补的')
    manager.undo()
    expect(ids(a)).toEqual(START)
    expect([byId(a, 's2').getAttribute('seconds'), words(a, 's2')]).toEqual([9, '二，别人补的'])
  })

  it('自己改过的时长又被别人改掉，这一镜再被自己移动：全部撤销以后还是别人改的时长', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    manager.edit(() => setOnBlocks(contentOf(a), [2], 'seconds', 8))
    setOnBlocks(contentOf(b), [2], 'seconds', 9)
    manager.move([2], 6)
    while (manager.undo());
    expect(ids(a)).toEqual(START)
    expect(byId(a, 's2').getAttribute('seconds')).toBe(9)
  })
})

describe('撤销以后每个窗口都一样', () => {
  it.each([
    [
      '删掉整镜',
      (manager: ScriptUndoManager) => manager.edit(() => removeBlocks(manager.scope[0] as Y.XmlFragment, [1])),
    ],
    ['移动整镜', (manager: ScriptUndoManager) => manager.move([1], 6)],
  ])('删掉后半句再撤回来，在中间加个逗号，然后%s再撤销', (_, change) => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    const text = () => textAt(a, 's1')
    type(a, text, '二三四五')
    manager.stopCapturing()
    edit(a, () => text().delete(2, 3))
    manager.undo()
    type(a, text, '，', 3)
    change(manager)
    manager.undo()
    expect(words(a, 's1')).toBe('一二三，四五')
    expect([contentOf(b).toString(), reopened(a)]).toEqual([contentOf(a).toString(), contentOf(a).toString()])
  })

  it('删掉又撤回来的镜后来被别人删了：接着撤销不会出错', () => {
    const { a, b } = peers(sample())
    const manager = managerOf(a)
    const setSeconds = (index: number, seconds: number) =>
      manager.edit(() => setOnBlocks(contentOf(a), [index], 'seconds', seconds))
    setSeconds(1, 8)
    manager.edit(() => removeBlocks(contentOf(a), [1]))
    manager.undo()
    setSeconds(1, 9)
    manager.undo()
    setSeconds(5, 7)
    removeBlocks(contentOf(b), [1])
    while (manager.undo());
    expect(ids(a)).toEqual(['A', 's2', 's3', 'B', 's4'])
    expect(byId(b, 's4').getAttribute('seconds')).toBe(6)
  })
})
