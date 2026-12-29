import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  addImages,
  contentOf,
  copyBlocks,
  createScriptDoc,
  importMarkdown,
  readScriptDoc,
  readShot,
  removeBlocks,
  removeImage,
  repairScriptDoc,
  ScriptUndoManager,
  setOnBlocks,
} from '../src/index.ts'
import { docJSON, field, image, shot } from './build.ts'
import { blocks, byId, ids, newShot, peers, sample, textAt, type } from './peers.ts'
import { story } from './story.ts'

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
    expect(repairScriptDoc(ydoc)).toBe(2)
    expect(new Set(ids(ydoc)).size).toBe(8)
    expect(ids(ydoc)[0]).toBe('s4')
    expect(repairScriptDoc(ydoc)).toBe(0)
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
