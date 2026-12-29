import { expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  createScriptDoc,
  importMarkdown,
  noteRestored,
  onRestored,
  readScriptDoc,
  rewriteContent,
} from '../src/index.ts'
import { doc, docJSON, field, p, segment, shot, text } from './build.ts'
import { blocks, byId, ids, peers, sample, textAt, type } from './peers.ts'
import { random, randomScript } from './random.ts'

it('随机两份内容互相换 300 次，换完和目标完全一样，编号不重复', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const live = createScriptDoc(randomScript(seed).doc)
    const next = random(seed + 9000)
    const mixed = [
      ...readScriptDoc(live).children.filter(() => next() > 0.25),
      ...readScriptDoc(createScriptDoc(randomScript(seed + 1000).doc)).children.slice(0, 3),
    ]
    if (next() < 0.5) mixed.sort(() => next() - 0.5)
    const target = doc(...docJSON(...mixed.map((node) => node.toJSON() as { type: string })).content!)
    rewriteContent(live, target)
    expect(readScriptDoc(live).toJSON(), `种子 ${seed}`).toEqual(target.toJSON())
  }
})

it('没变的和没挪的还是原来那几块，别人同时在里面打的字不丢', () => {
  const { a, b, offline } = peers(sample())
  const old = readScriptDoc(a)
  type(a, () => textAt(a, 's1'), '改过')
  const [first, second, third] = ['s1', 's2', 's3'].map((id) => byId(a, id))
  offline(() => {
    rewriteContent(a, old)
    type(b, () => textAt(b, 's2'), '，同时在写')
    type(b, () => textAt(b, 's1'), '，这里也在写')
  })
  expect([byId(a, 's1'), byId(a, 's2'), byId(a, 's3')]).toEqual([first, second, third])
  expect(readScriptDoc(a).toJSON()).toEqual(readScriptDoc(b).toJSON())
  expect(textAt(b, 's2').toJSON()).toBe('二，同时在写')
  expect(textAt(b, 's1').toJSON()).toContain('，这里也在写')
})

it('谁恢复的跟着内容一起同步：断线的窗口连上时才知道，看到的已经是新内容；存下来再打开也不会再说一遍', () => {
  const { a, b, offline } = peers(sample())
  const old = readScriptDoc(a)
  type(a, () => textAt(a, 's1'), '改过')
  const told: string[] = []
  onRestored(b, (by) => told.push(`${by}：${textAt(b, 's1').toJSON()}`))
  const restore = (by: string) =>
    a.transact(() => {
      rewriteContent(a, old)
      noteRestored(a, by)
    })
  offline(() => {
    restore('小林')
    restore('老张')
    expect(told).toEqual([])
  })
  expect(told).toEqual(['老张：一'])
  restore('老张')
  expect(told).toHaveLength(2)
  type(a, () => textAt(a, 's1'), '接着写')
  expect(told).toHaveLength(2)
})

it('只挪了一镜时，只动那一镜', () => {
  const live = sample()
  const before = blocks(live)
  const [a, s1, s2, s3, b, s4] = readScriptDoc(live).children
  rewriteContent(live, doc(...[a, s3, s1, s2, b, s4].map((node) => node!.toJSON() as { type: string })))
  expect(ids(live)).toEqual(['A', 's3', 's1', 's2', 'B', 's4'])
  expect(blocks(live).filter((block) => before.includes(block))).toHaveLength(5)
})

it('内容一样时什么都不动', () => {
  const live = createScriptDoc(importMarkdown('## A\n\n**1（3s）** 它**站**着\n镜头：固定\n\n- 甲\n- 乙\n').doc)
  let changed = false
  live.on('update', () => (changed = true))
  rewriteContent(live, readScriptDoc(live))
  expect(changed).toBe(false)
})

it('换了类型的、格式不同的、空的，都换得过去', () => {
  const live = createScriptDoc(docJSON(p('原来是说明', 'x'), shot({ id: 'y', seconds: 3 })))
  const target = doc(
    shot({ id: 'x', seconds: 2, size: '特写' }, field('visual', [text('粗', 'bold'), text('细')]), field('sound', '')),
    segment('', 'z', 9),
    p('', 'y'),
  )
  rewriteContent(live, target)
  expect(readScriptDoc(live).toJSON()).toEqual(target.toJSON())
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(live))
  expect(readScriptDoc(other).toJSON()).toEqual(target.toJSON())
})
