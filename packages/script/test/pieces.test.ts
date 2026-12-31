import { describe, expect, it } from 'vitest'
import {
  applyPatch,
  changedSince,
  createScriptDoc,
  newBlocks,
  PatchError,
  PIECE_TYPES,
  readPieces,
  readScriptDoc,
  seenAfter,
} from '../src/index.ts'
import type { JSONContent, NewPiece, Patch, PieceContent, PieceType } from '../src/index.ts'
import { docJSON, field, h, image, p, segment, shot, text } from './build.ts'
import { blocks, ids, peers, textAt, type } from './peers.ts'
import { normalize, random, randomScript } from './random.ts'

const board = () =>
  createScriptDoc(
    docJSON(
      p('小熊在拆快递。', 'p1'),
      h(2, '发布文案', 'h1'),
      segment('A · 厨房', 'a'),
      shot(
        { id: 's1', seconds: 5, size: '近景' },
        field('visual', '柜门开了一条缝。'),
        image('f'.repeat(64)),
        field('camera', '固定'),
        field('sound', ''),
        field('dialogue', '小熊：谁？'),
        field('dialogue', '小兔：我。'),
      ),
      shot({ id: 's2' }, field('visual', [text('灯'), text('灭了', 'bold')]), field('camera', ''), field('sound', '')),
      segment('B · 门口', 'b', 10),
      shot({ id: 's3', seconds: 9 }, field('visual', '门铃响了。')),
    ),
  )
const none: Patch = { insert: [], move: [], update: [], remove: [] }
const patch = (doc: ReturnType<typeof board>, change: Partial<Patch>) => applyPatch(doc, { ...none, ...change }, 15)
const read = (doc: ReturnType<typeof board>) => readPieces(readScriptDoc(doc), 15)
const find = (doc: ReturnType<typeof board>, id: string) => read(doc).find((piece) => piece.id === id)

describe('给 Agent 看', () => {
  it('一块一块列出来，镜有镜号，格有合计，空着的不列', () => {
    expect(read(board())).toEqual([
      { id: 'p1', type: 'text', markdown: '小熊在拆快递。' },
      { id: 'h1', type: 'text', markdown: '## 发布文案' },
      { id: 'a', type: 'segment', title: 'A · 厨房', targetSeconds: 15, totalSeconds: 5 },
      {
        id: 's1',
        type: 'shot',
        no: 1,
        seconds: 5,
        size: '近景',
        visual: '柜门开了一条缝。',
        camera: '固定',
        dialogue: '小熊：谁？\n小兔：我。',
        images: 1,
      },
      { id: 's2', type: 'shot', no: 2, visual: '灯**灭了**' },
      { id: 'b', type: 'segment', title: 'B · 门口', targetSeconds: 10, totalSeconds: 9 },
      { id: 's3', type: 'shot', no: 1, seconds: 9, visual: '门铃响了。' },
    ])
  })

  it('随便什么剧本，读到的原样写回去，内容不变', () => {
    const READ_ONLY = new Set(['type', 'no', 'totalSeconds', 'images'])
    for (let seed = 1; seed <= 300; seed += 1) {
      const { doc: json, defaultTarget } = randomScript(seed)
      const doc = createScriptDoc(json)
      const before = readScriptDoc(doc).toJSON() as JSONContent
      const update = readPieces(readScriptDoc(doc), defaultTarget)
        .filter(({ id, markdown }) => id && markdown !== '')
        .map((piece) => Object.fromEntries(Object.entries(piece).filter(([name]) => !READ_ONLY.has(name))))
      applyPatch(doc, { ...none, update: update as unknown as Patch['update'] }, defaultTarget)
      const after = readScriptDoc(doc).toJSON() as JSONContent
      expect(normalize(after, defaultTarget), `种子 ${seed}`).toEqual(normalize(before, defaultTarget))
    }
  })
})

describe('让 Agent 改', () => {
  it('只改写到的几样：别的字、参考图、编号都不动', () => {
    const doc = board()
    patch(doc, {
      update: [
        { id: 's1', seconds: 3.5, size: '无', dialogue: '小熊：是谁？\n小兔：是我。\n小熊：进来。' },
        { id: 's2', camera: '推近', note: '补拍' },
        { id: 'a', title: 'A · 客厅', targetSeconds: 12 },
        { id: 'b', targetSeconds: 15 },
      ],
    })
    expect(find(doc, 's1')).toEqual({
      id: 's1',
      type: 'shot',
      no: 1,
      seconds: 3.5,
      visual: '柜门开了一条缝。',
      camera: '固定',
      dialogue: '小熊：是谁？\n小兔：是我。\n小熊：进来。',
      images: 1,
    })
    expect(find(doc, 's2')).toMatchObject({ visual: '灯**灭了**', camera: '推近', note: '补拍' })
    expect(find(doc, 'a')).toMatchObject({ title: 'A · 客厅', targetSeconds: 12 })
    // 和剧本默认的一样就不单独记，以后改默认值时跟着变。
    expect(readScriptDoc(doc).child(5).attrs.targetSeconds).toBeNull()
    expect(ids(doc)).toEqual(['p1', 'h1', 'a', 's1', 's2', 'b', 's3'])
  })

  it('清空时长和文字：画面、镜头、音效留一行空的好接着填，别的那几行去掉', () => {
    const doc = board()
    patch(doc, { update: [{ id: 's1', seconds: 0, camera: '', dialogue: '' }] })
    expect(find(doc, 's1')).toEqual({
      id: 's1',
      type: 'shot',
      no: 1,
      size: '近景',
      visual: '柜门开了一条缝。',
      images: 1,
    })
    const shotNode = readScriptDoc(doc).child(3)
    expect(shotNode.children.map((child) => child.attrs.kind ?? 'image')).toEqual([
      'visual',
      'image',
      'camera',
      'sound',
    ])
  })

  it('以前的镜补上镜头角度和光影：排在镜头后面、音效前面；清空就去掉', () => {
    const doc = board()
    const kinds = () =>
      readScriptDoc(doc)
        .child(3)
        .children.map((child) => child.attrs.kind ?? 'image')
    patch(doc, { update: [{ id: 's1', angle: '俯拍', look: '清晨侧光\n胶片颗粒' }] })
    expect(find(doc, 's1')).toMatchObject({ camera: '固定', angle: '俯拍', look: '清晨侧光\n胶片颗粒' })
    expect(kinds()).toEqual(['visual', 'image', 'camera', 'angle', 'look', 'look', 'sound', 'dialogue', 'dialogue'])
    patch(doc, { update: [{ id: 's1', angle: '', look: '' }] })
    expect(kinds()).toEqual(['visual', 'image', 'camera', 'sound', 'dialogue', 'dialogue'])
  })

  it('文字换成几段：第一段还是原来的编号，挂在上面的评论还在', () => {
    const doc = board()
    patch(doc, { update: [{ id: 'p1', markdown: '- 小熊\n- 小兔\n\n在**拆**快递。' }] })
    const [list, second] = read(doc)
    expect(list).toEqual({ id: 'p1', type: 'text', markdown: '- 小熊\n- 小兔' })
    expect(second).toMatchObject({ type: 'text', markdown: '在**拆**快递。' })
  })

  it('别人正在同一镜里打的字还在', () => {
    const { a, b, offline } = peers(board())
    offline(() => {
      type(a, () => textAt(a, 's1'), '门外有光。')
      patch(b, { update: [{ id: 's1', seconds: 4, camera: '推近' }] })
    })
    expect(find(a, 's1')).toMatchObject({ seconds: 4, camera: '推近', visual: '柜门开了一条缝。门外有光。' })
    expect(read(b)).toEqual(read(a))
  })

  it('插到开头、中间、最后；插在同一块后面的，先写的在前面；返回新的编号', () => {
    const doc = board()
    const added = patch(doc, {
      insert: [
        { after: 's1', pieces: [{ type: 'shot', seconds: 2, visual: '特写，一只爪子。' }] },
        { after: 'end', pieces: [{ type: 'segment', title: 'C · 结尾' }] },
        { after: 's1', pieces: [{ type: 'text', markdown: '说明一\n\n说明二' }] },
        { after: 'start', pieces: [{ type: 'text', markdown: '# 选题' }] },
        { after: 'end', pieces: [{ type: 'shot', visual: '黑屏。', size: '全景', dialogue: '旁白：再见' }] },
      ],
    })
    expect(added.map((list) => list.length)).toEqual([1, 1, 2, 1, 1])
    const now = read(doc)
    expect(now.map(({ id }) => id)).toEqual([
      ...added[3]!,
      'p1',
      'h1',
      'a',
      's1',
      ...added[0]!,
      ...added[2]!,
      's2',
      'b',
      's3',
      ...added[1]!,
      ...added[4]!,
    ])
    expect(new Set(now.map(({ id }) => id)).size).toBe(now.length)
    // 没写景别的，和导入时一样从文字里认。
    expect(find(doc, added[0]![0]!)).toMatchObject({ seconds: 2, size: '特写', no: 2 })
    // 新的一镜也有画面、镜头、音效可以直接填。
    expect(blocks(doc).at(-1)!.length).toBe(4)
  })

  it('挪几块过去：按写的顺序排，编号和参考图都跟着', () => {
    const doc = board()
    patch(doc, { move: [{ ids: ['s3', 's1'], after: 'a' }] })
    expect(ids(doc)).toEqual(['p1', 'h1', 'a', 's3', 's1', 's2', 'b'])
    expect(find(doc, 's1')).toMatchObject({ images: 1, no: 2, visual: '柜门开了一条缝。' })
    patch(doc, { move: [{ ids: ['b', 'a'], after: 'end' }] })
    expect(ids(doc)).toEqual(['p1', 'h1', 's3', 's1', 's2', 'b', 'a'])
    patch(doc, { move: [{ ids: ['a', 's2'], after: 'start' }] })
    expect(ids(doc)).toEqual(['a', 's2', 'p1', 'h1', 's3', 's1', 'b'])
  })

  it('一次又插、又挪、又改、又删；删光了留一个空段落', () => {
    const doc = board()
    const [[id]] = patch(doc, {
      insert: [{ after: 's1', pieces: [{ type: 'shot', visual: '新的' }] }],
      move: [{ ids: ['s1'], after: 'b' }],
      update: [{ id: 's1', seconds: 6 }],
      remove: ['s2', 'p1'],
    }) as [string[]]
    expect(ids(doc)).toEqual(['h1', 'a', id, 'b', 's1', 's3'])
    expect(find(doc, 's1')).toMatchObject({ seconds: 6, images: 1 })
    patch(doc, { remove: ids(doc) as string[] })
    expect(read(doc)).toMatchObject([{ type: 'text', markdown: '' }])
  })

  it('有一处对不上就一处都不改，说清楚是哪一处', () => {
    const wrong: [Partial<Patch>, string][] = [
      [{ update: [{ id: '没有', seconds: 1 }] }, '没有编号是「没有」的内容块'],
      [{ remove: ['s1', ''] }, '没有编号是「」的内容块'],
      [{ insert: [{ after: 'x', pieces: [{ type: 'shot' }] }] }, '没有编号是「x」的内容块'],
      [{ move: [{ ids: ['s1', 's2'], after: 's2' }] }, '不能把「s2」挪到它自己后面'],
      [{ update: [{ id: 's1', markdown: '画面' }] }, '「s1」是镜，没有 markdown'],
      [{ update: [{ id: 'p1', visual: '画面' }] }, '「p1」是普通文字，没有 visual'],
      [{ insert: [{ after: 'a', pieces: [{ type: 'segment', seconds: 3 }] }] }, '格没有 seconds'],
      [{ update: [{ id: 'p1', markdown: ' ' }] }, '「p1」的 markdown 是空的，要删掉它请用 remove'],
      [{ insert: [{ after: 'a', pieces: [{ type: 'text' }] }] }, '普通文字要写 markdown'],
    ]
    for (const [change, message] of wrong) {
      const doc = board()
      const before = read(doc)
      const attempt = () => patch(doc, { insert: [{ after: 'start', pieces: [{ type: 'shot' }] }], ...change })
      expect(attempt, message).toThrow(new PatchError(message))
      expect(read(doc)).toEqual(before)
    }
  })

  it('新建剧本：一块一块变成正文，控制符去掉，什么都没有时是一个空段落', () => {
    const doc = createScriptDoc(
      docJSON(
        ...newBlocks(
          [
            { type: 'text', markdown: '小故事\u0007' },
            { type: 'segment', title: 'A · 厨房\n二', targetSeconds: 12 },
            { type: 'shot', seconds: 3.24, visual: '开门。\r\n\r\n关门。', sound: '吱\u0000呀' },
          ],
          15,
        ),
      ),
    )
    expect(read(doc)).toMatchObject([
      { type: 'text', markdown: '小故事' },
      { type: 'segment', title: 'A · 厨房 二', targetSeconds: 12, totalSeconds: 3.2 },
      { type: 'shot', seconds: 3.2, visual: '开门。\n关门。', sound: '吱 呀' },
    ])
    expect(newBlocks([], 15)).toMatchObject([{ type: 'paragraph' }])
  })

  it('随便怎么改，结构都是好的，编号不重复，没提到的一块都不变', () => {
    const CONTENT: Record<PieceType, PieceContent> = {
      text: { markdown: '# 甲\n\n- 乙\n\n| 丙 | 丁 |\n| --- | --- |\n| 1 | 2 |\n\n---' },
      segment: { title: 'A · 新的' },
      shot: { visual: '**1（2s）**\n镜头：低', dialogue: '甲：*好*', seconds: 2.5 },
    }
    const NEW = PIECE_TYPES.map((type): NewPiece => ({ type, ...CONTENT[type] }))
    for (let seed = 1; seed <= 300; seed += 1) {
      const doc = createScriptDoc(randomScript(seed).doc)
      const next = random(seed + 500)
      const before = new Map(read(doc).map((piece, i) => [piece.id, readScriptDoc(doc).child(i)]))
      before.delete('')
      const all = [...before.keys()]
      const some = () => all.filter(() => next() < 0.3)
      const place = () => (next() < 0.2 ? 'start' : (all[Math.floor(next() * all.length * 1.3)] ?? 'end'))
      const types = new Map(read(doc).map(({ id, type }) => [id, type]))
      const after = place()
      const change: Patch = {
        insert: [
          { after: place(), pieces: NEW },
          { after: place(), pieces: NEW.slice(1) },
        ],
        move: [{ ids: some().filter((id) => id !== after), after }],
        update: some().map((id) => ({ id, ...CONTENT[types.get(id)!] })),
        remove: some(),
      }
      const added = patch(doc, change)
      const now = readScriptDoc(doc)
      now.check()
      const found = new Map(read(doc).map((piece, i) => [piece.id, now.child(i)]))
      const own = ids(doc).filter(Boolean)
      expect(new Set(own).size, `种子 ${seed}`).toBe(own.length)
      const touched = new Set([...change.remove, ...change.update.map(({ id }) => id)])
      for (const [id, node] of before) {
        if (!touched.has(id)) expect(found.get(id)?.toJSON(), `种子 ${seed}`).toEqual(node.toJSON())
      }
      for (const id of change.remove) expect(found.has(id), `种子 ${seed}`).toBe(false)
      for (const id of added.flat().filter(Boolean)) expect(found.has(id), `种子 ${seed}`).toBe(true)
    }
  })

  it('认得出哪几块被别人改过、删掉了，只挪了位置的不算', () => {
    const doc = board()
    const before = readScriptDoc(doc)
    type(doc, () => textAt(doc, 's1'), '门外有光。')
    patch(doc, { move: [{ ids: ['s2'], after: 'end' }], remove: ['p1'] })
    expect(changedSince(before, readScriptDoc(doc), ['s3', 's2', 's1', 'p1', '没有'])).toEqual(['s1', 'p1'])
  })

  it('自己改过的算见过，别人这期间改的、加的都不算', () => {
    const doc = board()
    const before = readScriptDoc(doc)
    type(doc, () => textAt(doc, 's1'), '门外有光。')
    const [others] = patch(doc, { insert: [{ after: 's1', pieces: [{ type: 'shot', visual: '别人加的。' }] }] }).flat()
    const [own] = patch(doc, {
      insert: [{ after: 'end', pieces: [{ type: 'shot', visual: '自己加的。' }] }],
      update: [{ id: 's2', seconds: 4 }],
      remove: ['p1'],
    }).flat()
    const now = readScriptDoc(doc)
    const seen = seenAfter(before, now, ['s2', 'p1', own!])
    const all = ['s1', 's2', 's3', 'p1', own!, others!]
    expect(changedSince(seen, now, all)).toEqual(['s1', others])
    expect(changedSince(now, now, all)).toEqual([])
  })
})
