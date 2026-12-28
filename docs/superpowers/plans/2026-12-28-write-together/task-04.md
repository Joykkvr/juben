# Task 4: 协作数据的移动、批量修改和撤销

> 第 4 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 4 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 几个人同时改同一份数据不会互相弄丢：移动时别人打的字还在原来那一镜；撤销只撤自己的。

**怎么验证：** `pnpm test`，新增 21 条。

**Files:**

- Create: `packages/script/src/ydoc.ts` — 协作数据的创建、读取、补编号
- Create: `packages/script/src/blocks.ts` — 移动、复制、删除、批量改、参考图，直接改协作数据
- Create: `packages/script/src/undo.ts` — 只撤自己的操作，保住别人写的字
- Modify: `packages/script/src/index.ts:11`
- Test: `packages/script/test/peers.ts` — 模拟几个人同时改
- Test: `packages/script/test/collab.test.ts` — 同时改、移动、撤销

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/script/src/ids.ts
function newId(): string

// packages/script/src/nodes.ts
const scriptSchema: Schema

// packages/script/test/build.ts
const docJSON: (...content: JSONContent[]) => JSONContent
const field: (kind: string, value: string | JSONContent[]) => JSONContent
const image: (assetId: string) => JSONContent
const p: (value: string | JSONContent[], id: string | null = null) => JSONContent
const segment: (title: string, id: string | null = null, targetSeconds: number | null = null) => JSONContent
const shot: (
  attrs: { id?: string | null; seconds?: number | null; size?: string | null },
  ...content: JSONContent[]
) => JSONContent

// packages/script/test/story.ts
function story(no: number): string
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// packages/script/src/blocks.ts
function copyBlocks(content: Y.XmlFragment, indexes: readonly number[], to: number): Y.XmlElement[]
function removeBlocks(content: Y.XmlFragment, indexes: readonly number[]): void
function setOnBlocks(
  content: Y.XmlFragment,
  indexes: readonly number[],
  name: 'size' | 'seconds',
  value: string | number | null,
): void
function addImages(content: Y.XmlFragment, index: number, assetIds: readonly string[], at = Infinity): void
function removeImage(content: Y.XmlFragment, index: number, assetId: string): void

// packages/script/src/undo.ts
class ScriptUndoManager extends Y.UndoManager {
  constructor(content: Y.XmlFragment)
  edit(work: () => void): void
  move(indexes: readonly number[], to: number): boolean
}

// packages/script/src/ydoc.ts
const CONTENT_FIELD = 'content'
const FORMAT_VERSION = 1
const contentOf: (ydoc: Y.Doc) => Y.XmlFragment
function createScriptDoc(json: JSONContent): Y.Doc
function readScriptDoc(ydoc: Y.Doc): PMNode
const WITH_ID: ReadonlySet<string>
function repairIds(ydoc: Y.Doc): number
```

---

- [x] **Step 1: 写测试**

`peers.ts` 模拟几个人各拿一份数据同时改，再互相同步。

新建 `packages/script/test/peers.ts`：

```ts
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { contentOf } from '../src/index.ts'

/** 两个人各开一份文档，默认实时同步；offline 里的改动等结束时再合并。 */
export function peers(source: Y.Doc) {
  const update = Y.encodeStateAsUpdate(source)
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  for (const doc of [a, b]) Y.applyUpdate(doc, update, 'remote')
  let online = true
  const pipe = (from: Y.Doc, to: Y.Doc) =>
    from.on('update', (change: Uint8Array, origin: unknown) => {
      if (online && origin !== 'remote') Y.applyUpdate(to, change, 'remote')
    })
  pipe(a, b)
  pipe(b, a)
  const catchUp = (from: Y.Doc, to: Y.Doc) =>
    Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'remote')
  return {
    a,
    b,
    offline(work: () => void) {
      online = false
      work()
      catchUp(a, b)
      catchUp(b, a)
      online = true
    },
  }
}

export const blocks = (doc: Y.Doc) => contentOf(doc).toArray() as Y.XmlElement[]
export const ids = (doc: Y.Doc) => blocks(doc).map((block) => block.getAttribute('id'))
export const byId = (doc: Y.Doc, id: string) => blocks(doc).find((block) => block.getAttribute('id') === id)!

/** 某一镜里第 n 段文字。 */
export function textAt(doc: Y.Doc, id: string, n = 0): Y.XmlText {
  const field = byId(doc, id).get(n) as Y.XmlElement
  if (field.length === 0) field.insert(0, [new Y.XmlText()])
  return field.get(0) as Y.XmlText
}

/** 模拟编辑器里的一次输入，来源标记和真实编辑器一样。 */
export function type(doc: Y.Doc, target: () => Y.XmlText, value: string, at?: number) {
  doc.transact(() => {
    const text = target()
    text.insert(at ?? text.length, value)
  }, ySyncPluginKey)
}

export const edit = (doc: Y.Doc, work: () => void) => doc.transact(work, ySyncPluginKey)
```

新建 `packages/script/test/collab.test.ts`：

```ts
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
```

- [x] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run packages/script/test/collab.test.ts
```

预期：失败，提示 `createScriptDoc is not a function`。

- [x] **Step 3: 写协作数据的创建和读取**

初始内容只能由主机写一次；页面也写的话，重连时内容会重复。

新建 `packages/script/src/ydoc.ts`：

```ts
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { newId } from './ids.ts'
import { scriptSchema } from './nodes.ts'

/** 正文在协作文档里的名字，页面的协作扩展也要用这个名字。 */
export const CONTENT_FIELD = 'content'

/** 剧本结构有不兼容的变化时加 1。格式号低的旧页面只能读，不能写。 */
export const FORMAT_VERSION = 1

export const contentOf = (ydoc: Y.Doc): Y.XmlFragment => ydoc.getXmlFragment(CONTENT_FIELD)

/** 写入初始内容。只能由主机调用一次；页面也写的话，重连时内容会重复。 */
export function createScriptDoc(json: JSONContent): Y.Doc {
  const ydoc = new Y.Doc()
  ydoc.transact(() => {
    prosemirrorJSONToYXmlFragment(scriptSchema, json, contentOf(ydoc))
    repairIds(ydoc)
  })
  return ydoc
}

export function readScriptDoc(ydoc: Y.Doc): PMNode {
  return yXmlFragmentToProseMirrorRootNode(contentOf(ydoc), scriptSchema)
}

/** 有永久编号的内容块。 */
export const WITH_ID: ReadonlySet<string> = new Set(['segment', 'shot', 'paragraph', 'heading'])

function* elementsIn(parent: Y.XmlFragment): Generator<Y.XmlElement> {
  for (const child of parent.toArray()) {
    if (!(child instanceof Y.XmlElement)) continue
    yield child
    yield* elementsIn(child)
  }
}

/** 给这些内容块和它们里面的段落都换新编号，复制时用。 */
export function renewIds(elements: Y.XmlElement[]): void {
  for (const element of elements) {
    if (WITH_ID.has(element.nodeName)) element.setAttribute('id', newId())
    for (const inner of elementsIn(element)) if (WITH_ID.has(inner.nodeName)) inner.setAttribute('id', newId())
  }
}

/** 补上缺少的编号，重复的给后出现的那个换新编号，返回改了几处。主机每次保存前调用。 */
export function repairIds(ydoc: Y.Doc): number {
  const seen = new Set<string>()
  const broken: Y.XmlElement[] = []
  for (const element of elementsIn(contentOf(ydoc))) {
    if (!WITH_ID.has(element.nodeName)) continue
    const id = element.getAttribute('id')
    if (id && !seen.has(id)) seen.add(id)
    else broken.push(element)
  }
  if (broken.length > 0) {
    ydoc.transact(() => {
      for (const element of broken) element.setAttribute('id', newId())
    })
  }
  return broken.length
}
```

- [x] **Step 4: 写移动、复制、删除、批量改**

这些操作直接改协作数据，不经过编辑器。编辑器是拿新旧两份文档从两头往中间比对，一次改好几处时，它可能把第 2 镜的内容改写成第 3 镜，正在第 3 镜打字的人就写到别处去了。

新建 `packages/script/src/blocks.ts`：

```ts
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
```

- [x] **Step 5: 写撤销**

协作库自带的撤销管理器不够用，多两条规则：撤销「新建镜」时，里面有别人写的字就保留；撤销移动时，内容被别人改过就带着现在的内容移回去，不恢复旧内容。

新建 `packages/script/src/undo.ts`：

```ts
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
```

修改 `packages/script/src/index.ts`：

```diff
--- a/packages/script/src/index.ts
+++ b/packages/script/src/index.ts
@@ -9,3 +9,6 @@
 export { exportMarkdown, exportSegment } from './markdown/export.ts'
 export type { ExportInput } from './markdown/export.ts'
 export { matchFieldLine, matchShotMarker } from './markdown/syntax.ts'
+export * from './blocks.ts'
+export * from './undo.ts'
+export * from './ydoc.ts'
```

- [x] **Step 6: 运行，确认通过**

运行：

```bash
pnpm vitest run packages/script/test/collab.test.ts
```

预期：通过，显示 `Tests 21 passed (21)`。

- [x] **Step 7: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(script): 协作数据的移动、批量修改和撤销"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
