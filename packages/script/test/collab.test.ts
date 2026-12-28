import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  addImages,
  contentOf,
  copyBlocks,
  createScriptDoc,
  importMarkdown,
  moveBlocks,
  readScriptDoc,
  readShot,
  removeBlocks,
  removeImage,
  repairIds,
  ScriptUndoManager,
  setOnBlocks,
} from '../src/index.ts'
import { docJSON, field, image, p, segment, shot } from './build.ts'
import { blocks, byId, edit, ids, peers, textAt, type } from './peers.ts'
import { story } from './story.ts'

const sample = () =>
  createScriptDoc(
    docJSON(
      segment('A', 'A'),
      shot({ id: 's1', seconds: 3 }, field('visual', '一')),
      shot({ id: 's2', seconds: 4, size: '中景' }, field('visual', '二')),
      shot({ id: 's3', seconds: 5 }, field('visual', '三')),
      segment('B', 'B'),
      shot({ id: 's4', seconds: 6 }, field('visual', '四')),
    ),
  )

const newShot = (id: string) => {
  const element = new Y.XmlElement('shot')
  element.setAttribute('id', id)
  const visual = new Y.XmlElement('field')
  visual.setAttribute('kind', 'visual')
  visual.insert(0, [new Y.XmlText()])
  element.insert(0, [visual])
  return element
}

describe('协作文档', () => {
  it('整份剧本写进去再读出来，一个字不差', () => {
    const { doc } = importMarkdown(story(3))
    expect(readScriptDoc(createScriptDoc(doc)).textContent).toBe(
      readScriptDoc(peers(createScriptDoc(doc)).b).textContent,
    )
    expect(readScriptDoc(createScriptDoc(doc)).childCount).toBe(doc.content!.length)
  })

  it('补上缺少的编号，重复的给后出现的换新编号，内容不动', () => {
    const ydoc = sample()
    contentOf(ydoc).insert(0, [newShot('s4'), new Y.XmlElement('paragraph')])
    expect(repairIds(ydoc)).toBe(2)
    expect(new Set(ids(ydoc)).size).toBe(8)
    expect(ids(ydoc)[0]).toBe('s4')
    expect(repairIds(ydoc)).toBe(0)
  })
})

describe('参考图', () => {
  const withImages = () =>
    createScriptDoc(docJSON(shot({ id: 's' }, image('a'), field('visual', '一'), image('b'), image('c'))))
  const images = (ydoc: Y.Doc) => readShot(readScriptDoc(ydoc).child(0)).images

  it('放到指定位置，不填就放最后，已经有的不重复放', () => {
    const ydoc = withImages()
    addImages(contentOf(ydoc), 0, ['d'], 1)
    addImages(contentOf(ydoc), 0, ['a', 'e', 'e'])
    expect(images(ydoc)).toEqual(['a', 'd', 'b', 'c', 'e'])
    expect(String(textAt(ydoc, 's', 1))).toBe('一')
  })

  it('拿掉一张，其他不动', () => {
    const ydoc = withImages()
    removeImage(contentOf(ydoc), 0, 'b')
    expect(images(ydoc)).toEqual(['a', 'c'])
  })

  it('两个人同时把同一张图换位置，只显示一次', () => {
    const { a, b, offline } = peers(withImages())
    offline(() => {
      for (const [ydoc, at] of [
        [a, 0],
        [b, 1],
      ] as const) {
        removeImage(contentOf(ydoc), 0, 'c')
        addImages(contentOf(ydoc), 0, ['c'], at)
      }
    })
    expect(images(a).toSorted()).toEqual(['a', 'b', 'c'])
    expect(images(a)).toEqual(images(b))
  })
})

describe('批量修改', () => {
  it('删掉不相邻的几镜，同时别人在留下的那一镜打字，字还在', () => {
    const { a, b, offline } = peers(sample())
    const third = textAt(b, 's3')
    offline(() => {
      removeBlocks(contentOf(a), [5, 1, 2])
      type(b, () => third, '继续写')
    })
    expect(ids(a)).toEqual(['A', 's3', 'B'])
    expect([String(textAt(a, 's3')), String(textAt(b, 's3'))]).toEqual(['三继续写', '三继续写'])
  })

  it('全删光时留一个空段落', () => {
    const ydoc = sample()
    removeBlocks(contentOf(ydoc), [0, 1, 2, 3, 4, 5])
    expect(blocks(ydoc).map((block) => block.nodeName)).toEqual(['paragraph'])
    expect(ids(ydoc)[0]).toHaveLength(16)
  })

  it('一起改景别和清空，其他不动', () => {
    const ydoc = sample()
    setOnBlocks(contentOf(ydoc), [1, 3], 'size', '特写')
    setOnBlocks(contentOf(ydoc), [2], 'size', null)
    expect(blocks(ydoc).map((block) => block.getAttribute('size'))).toEqual([
      undefined,
      '特写',
      undefined,
      '特写',
      undefined,
      undefined,
    ])
    expect(byId(ydoc, 's1').getAttribute('seconds')).toBe(3)
  })

  it('复制出来的内容一样，编号是新的', () => {
    const ydoc = sample()
    copyBlocks(contentOf(ydoc), [0, 1, 2, 3], 4)
    const all = ids(ydoc)
    expect([all.length, new Set(all).size]).toEqual([10, 10])
    const copied = readScriptDoc(ydoc)
    expect([4, 5, 6, 7].map((i) => copied.child(i).textContent)).toEqual(['A', '一', '二', '三'])
    expect(copied.child(6).attrs).toMatchObject({ seconds: 4, size: '中景' })
  })

  it('每次批量修改单独算一步，撤销后恢复原样', () => {
    const ydoc = sample()
    const manager = new ScriptUndoManager(contentOf(ydoc))
    const before = readScriptDoc(ydoc).toJSON()
    manager.edit(() => removeBlocks(contentOf(ydoc), [1, 3]))
    manager.edit(() => setOnBlocks(contentOf(ydoc), [1], 'size', '特写'))
    manager.undo()
    expect(ids(ydoc)).toEqual(['A', 's2', 'B', 's4'])
    manager.undo()
    expect(readScriptDoc(ydoc).toJSON()).toEqual(before)
    manager.redo()
    expect(ids(ydoc)).toEqual(['A', 's2', 'B', 's4'])
  })
})

describe('移动', () => {
  it('移到别的格，编号、属性、文字都不变', () => {
    const ydoc = sample()
    moveBlocks(contentOf(ydoc), [2], 6)
    expect(ids(ydoc)).toEqual(['A', 's1', 's3', 'B', 's4', 's2'])
    const moved = byId(ydoc, 's2')
    expect([moved.getAttribute('size'), String(textAt(ydoc, 's2'))]).toEqual(['中景', '二'])
    expect(moved.getAttribute('seconds')).toBe(4)
  })

  it('多选一起移，保持原来的先后', () => {
    const ydoc = sample()
    moveBlocks(contentOf(ydoc), [5, 1], 3)
    expect(ids(ydoc)).toEqual(['A', 's2', 's1', 's4', 's3', 'B'])
  })

  it('放回原处不算移动', () => {
    const ydoc = sample()
    expect([
      moveBlocks(contentOf(ydoc), [1, 2], 1),
      moveBlocks(contentOf(ydoc), [1, 2], 3),
      moveBlocks(contentOf(ydoc), [], 0),
    ]).toEqual([null, null, null])
  })

  it('一人移第 2 镜，另一人在第 3 镜打字，字仍在第 3 镜', () => {
    const { a, b, offline } = peers(sample())
    const third = textAt(b, 's3')
    offline(() => {
      moveBlocks(contentOf(a), [2], 1)
      type(b, () => third, '继续写')
    })
    expect(ids(a)).toEqual(['A', 's2', 's1', 's3', 'B', 's4'])
    expect([String(textAt(a, 's3')), String(textAt(b, 's3'))]).toEqual(['三继续写', '三继续写'])
  })
})

describe('撤销', () => {
  it('移动可以撤销和重做', () => {
    const ydoc = peers(sample()).a
    const manager = new ScriptUndoManager(contentOf(ydoc))
    const before = ids(ydoc)
    manager.move([1, 2], 6)
    const after = ids(ydoc)
    expect(after).toEqual(['A', 's3', 'B', 's4', 's1', 's2'])
    for (let round = 0; round < 3; round += 1) {
      manager.undo()
      expect(ids(ydoc)).toEqual(before)
      manager.redo()
      expect(ids(ydoc)).toEqual(after)
    }
  })

  it('移动后别人改了字：撤销时镜回到原处，别人的字还在，重做也不丢', () => {
    const { a, b } = peers(sample())
    const manager = new ScriptUndoManager(contentOf(a))
    manager.move([2], 6)
    type(b, () => textAt(b, 's2'), '，别人补的')
    manager.undo()
    expect(ids(a)).toEqual(['A', 's1', 's2', 's3', 'B', 's4'])
    expect([String(textAt(a, 's2')), String(textAt(b, 's2'))]).toEqual(['二，别人补的', '二，别人补的'])
    type(b, () => textAt(b, 's2'), '，又补')
    manager.redo()
    expect(ids(b)).toEqual(['A', 's1', 's3', 'B', 's4', 's2'])
    expect(String(textAt(b, 's2'))).toBe('二，别人补的，又补')
  })

  it('移动后又被别人移走：撤销不起作用，也不会变成两份', () => {
    const { a, b } = peers(sample())
    const manager = new ScriptUndoManager(contentOf(a))
    manager.move([2], 6)
    moveBlocks(contentOf(b), [5], 0)
    const order = ids(b)
    expect(manager.undo()).toBeNull()
    expect(ids(a)).toEqual(order)
  })

  it('撤销新建镜：没人写就删掉，有别人写的字就保留，编号还在', () => {
    const { a, b } = peers(sample())
    const manager = new ScriptUndoManager(contentOf(a))
    edit(a, () => contentOf(a).insert(1, [newShot('x')]))
    manager.undo()
    expect(ids(a)).not.toContain('x')

    manager.redo()
    type(b, () => textAt(b, 'x'), '别人写的')
    manager.undo()
    expect(ids(b)).toContain('x')
    expect(String(textAt(b, 'x'))).toBe('别人写的')
  })

  it('别人写过字的镜，自己改的景别照样能撤销', () => {
    const { a, b } = peers(sample())
    const manager = new ScriptUndoManager(contentOf(a))
    edit(a, () => contentOf(a).insert(1, [newShot('x')]))
    manager.stopCapturing()
    type(b, () => textAt(b, 'x'), '别人写的')
    edit(a, () => byId(a, 'x').setAttribute('size', '特写'))
    manager.undo()
    expect(byId(a, 'x').getAttribute('size')).toBeUndefined()
    expect(ids(a)).toContain('x')
  })

  it('撤销只撤自己的字', () => {
    const { a, b } = peers(sample())
    const manager = new ScriptUndoManager(contentOf(a))
    type(a, () => textAt(a, 's1'), '我写的')
    type(b, () => textAt(b, 's1'), '别人写的')
    manager.undo()
    expect(String(textAt(b, 's1'))).toBe('一别人写的')
  })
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
  const manager = new ScriptUndoManager(contentOf(ydoc))
  const names = () => blocks(ydoc).map((block) => block.nodeName)
  manager.move([0, 1, 2], 4)
  expect(names()).toEqual(['segment', 'segment', 'shot', 'bulletList'])
  manager.undo()
  expect(names()).toEqual(['segment', 'shot', 'bulletList', 'segment'])
  manager.redo()
  expect(names()).toEqual(['segment', 'segment', 'shot', 'bulletList'])
})
