import { describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import {
  buildOutline,
  contentOf,
  createScriptDoc,
  exportMarkdown,
  fitSeconds,
  importMarkdown,
  insertStoryboard,
  isWritten,
  partsOf,
  plainDoc,
  readScriptDoc,
  removeBlocks,
  scriptSchema,
  textOf,
  toTenths,
} from '../src/index.ts'
import type { JSONContent, Storyboard, StoryboardShot } from '../src/index.ts'
import { doc, docJSON, field, h, p, segment, shot } from './build.ts'
import { blocks, ids, peers, type } from './peers.ts'
import { random, randomScript } from './random.ts'

const sum = (seconds: number[]) => seconds.reduce((total, value) => total + toTenths(value), 0)

const take = (visual: string, more: Partial<StoryboardShot> = {}): StoryboardShot => ({
  size: null,
  seconds: 3,
  visual,
  camera: '',
  angle: '',
  look: '',
  sound: '',
  dialogue: [],
  ...more,
})
const board = (...titles: string[]): Storyboard => ({
  segments: titles.map((title) => ({ title, shots: [take(`${title}一`), take(`${title}二`, { seconds: 6 })] })),
  post: { title: '好运来了', body: '第一句。\n第二句。', tags: ['清河小馆', '小汤圆'] },
})
const story = () => createScriptDoc(docJSON(p('小兔子在拆快递。', 'x'), p('云朵翻了个身。', 'y')))
const plain = (ydoc: Y.Doc) => readScriptDoc(ydoc).children.map((node) => [node.type.name, node.textContent])

describe('凑时长', () => {
  it('随便多少镜，合计都正好等于目标，每镜至少 0.5 秒', () => {
    for (let seed = 1; seed <= 2000; seed += 1) {
      const next = random(seed)
      const seconds = Array.from({ length: 1 + Math.floor(next() * 20) }, () => 0.05 + next() * 12)
      const target = toTenths(seconds.length * 0.5 + next() * 60) / 10
      const fitted = fitSeconds(seconds, target)
      expect(sum(fitted), `种子 ${seed}`).toBe(toTenths(target))
      expect(Math.min(...fitted), `种子 ${seed}`).toBeGreaterThanOrEqual(0.5)
      for (const value of fitted) expect(toTenths(value) / 10).toBe(value)
    }
  })

  it('本来就对的一个都不改，差一点的按比例调', () => {
    expect(fitSeconds([3, 2.5, 2.5, 4, 3], 15)).toEqual([3, 2.5, 2.5, 4, 3])
    expect(fitSeconds([0.5, 14.5], 15)).toEqual([0.5, 14.5])
    expect(fitSeconds([1, 1, 1], 15)).toEqual([5, 5, 5])
    const [short, middle, long] = fitSeconds([1, 2, 4], 15) as [number, number, number]
    expect(short < middle && middle < long).toBe(true)
  })

  it('目标太短，每镜分不到 0.5 秒时，还是凑到正好', () => {
    const fitted = fitSeconds([3, 3, 3, 3, 3, 3, 3], 3)
    expect(sum(fitted)).toBe(30)
    expect(Math.min(...fitted)).toBeGreaterThanOrEqual(0.4)
  })
})

describe('找小故事和发布文案', () => {
  it('第一格前面的是小故事，「发布文案」下面的不算', () => {
    const { story: before, post } = partsOf(
      doc(
        h(1, '选题'),
        p('介绍'),
        p('小故事'),
        h(2, ' 发布文案 '),
        p('标题'),
        h(3, '备用'),
        p('正文'),
        segment('A · 厨房'),
        p('格里的说明'),
        shot({ seconds: 3 }, field('visual', '画面')),
      ),
    )
    expect(textOf(before)).toBe('选题\n介绍\n小故事')
    expect(textOf(post!)).toBe('标题\n备用\n正文')
  })

  it('没有格、只有镜，和文案写在最后的，也找得到', () => {
    const { story: before, post } = partsOf(
      doc(p('小故事'), shot({ seconds: 3 }, field('visual', '画面')), p('说明'), h(4, '发布文案'), p('正文')),
    )
    expect([textOf(before), textOf(post!)]).toEqual(['小故事', '正文'])
    expect(partsOf(doc(p('只有小故事'), h(2, '别的标题'), p('还是小故事'))).post).toBeNull()
    const between = partsOf(doc(h(2, '发布文案'), p('正文'), h(2, '小故事'), p('写在后面')))
    expect([textOf(between.story), textOf(between.post!)]).toEqual(['小故事\n写在后面', '正文'])
  })

  it('列表和换行都读得出文字', () => {
    const { doc: json } = importMarkdown('- 甲\n- 乙\n\n第一行\n第二行\n\n---\n\n丙')
    expect(textOf(partsOf(scriptSchema.nodeFromJSON(json)).story)).toBe('甲\n乙\n第一行\n第二行\n\n丙')
  })

  it('有镜头或者有文案，就算写过', () => {
    expect(isWritten(doc(p('小故事')))).toBe(false)
    expect(isWritten(doc(p('小故事'), segment('A · 空的一格')))).toBe(false)
    expect(isWritten(doc(p('小故事'), shot({}, field('visual', ''))))).toBe(true)
    expect(isWritten(doc(p('小故事'), h(2, '发布文案')))).toBe(true)
  })
})

describe('放进剧本', () => {
  it('文案接在小故事后面，分镜接在文案后面，合计正好等于目标', () => {
    const live = story()
    const first = insertStoryboard(live, board('厨房 · 白天', '客厅 · 晚上'), 15)
    expect(readScriptDoc(live).child(7).attrs.id).toBe(first)
    expect(plain(live)).toEqual([
      ['paragraph', '小兔子在拆快递。'],
      ['paragraph', '云朵翻了个身。'],
      ['heading', '发布文案'],
      ['paragraph', '好运来了'],
      ['paragraph', '第一句。'],
      ['paragraph', '第二句。'],
      ['paragraph', '#清河小馆 #小汤圆'],
      ['segment', 'A · 厨房 · 白天'],
      ['shot', '厨房 · 白天一'],
      ['shot', '厨房 · 白天二'],
      ['segment', 'B · 客厅 · 晚上'],
      ['shot', '客厅 · 晚上一'],
      ['shot', '客厅 · 晚上二'],
    ])
    const outline = buildOutline(readScriptDoc(live), 15)
    expect(outline.segments.map(({ status, totalTenths }) => [status, totalTenths])).toEqual([
      ['ok', 150],
      ['ok', 150],
    ])
    readScriptDoc(live).check()
    expect(new Set(ids(live)).size).toBe(13)
    expect(ids(live).every(Boolean)).toBe(true)
  })

  it('一镜里的每一项都放对地方：画面分行的拆成几段，没写的镜头和音效留着空位', () => {
    const live = story()
    const full = take('推门。\n\n 走进来。 ', {
      size: '中近景',
      camera: '缓慢推近，\n停住',
      angle: '平视',
      look: '清晨侧光，\n暖黄色调',
      sound: '门响',
      dialogue: ['小汤圆：到了叫我。', '小馒头：好。\n慢点。'],
    })
    insertStoryboard(live, { ...board(), segments: [{ title: '门口', shots: [full, take('空的')] }] }, 15)
    const [first, second] = readScriptDoc(live).children.filter(({ type: { name } }) => name === 'shot')
    expect(first!.attrs).toMatchObject({ size: '中近景', seconds: 7.5 })
    expect(first!.children.map((node) => [node.attrs.kind, node.textContent])).toEqual([
      ['visual', '推门。'],
      ['visual', '走进来。'],
      ['camera', '缓慢推近， 停住'],
      ['angle', '平视'],
      ['look', '清晨侧光， 暖黄色调'],
      ['sound', '门响'],
      ['dialogue', '小汤圆：到了叫我。'],
      ['dialogue', '小馒头：好。'],
      ['dialogue', '慢点。'],
    ])
    expect(second!.children.map((node) => [node.attrs.kind, node.textContent])).toEqual([
      ['visual', '空的'],
      ['camera', ''],
      ['sound', ''],
    ])
  })

  it('字母接着已有的格往后排，AI 自己写的去掉；文案还是在第一格前面', () => {
    const live = createScriptDoc(docJSON(p('小故事'), segment('A · 空的一格'), p('说明')))
    insertStoryboard(live, board('A · 厨房', 'B、客厅', 'Vlog 开场', '  '), 15)
    expect(plain(live).filter(([name]) => name === 'segment')).toEqual([
      ['segment', 'A · 空的一格'],
      ['segment', 'B · 厨房'],
      ['segment', 'C · 客厅'],
      ['segment', 'D · Vlog 开场'],
      ['segment', 'E'],
    ])
    expect(plain(live).slice(0, 2)).toEqual([
      ['paragraph', '小故事'],
      ['heading', '发布文案'],
    ])
  })

  it('话题写在最后一行，没有话题时不留空行', () => {
    const live = story()
    insertStoryboard(
      live,
      { ...board('厨房'), post: { title: '标题', body: '正文', tags: ['好运', '跨\u0000年'] } },
      15,
    )
    const bare = story()
    insertStoryboard(bare, { ...board('厨房'), post: { title: '标题', body: '正文', tags: [] } }, 15)
    expect(textOf(partsOf(readScriptDoc(live)).post!)).toBe('标题\n正文\n#好运 #跨 年')
    expect(textOf(partsOf(readScriptDoc(bare)).post!)).toBe('标题\n正文')
  })

  it('里面的 Markdown、网页代码和看不见的符号都只当普通文字，导出再导入一字不差', () => {
    const tricky = '**粗** <img src=x onerror=alert(1)> `码` 镜头：固定 # 不是标题'
    const live = story()
    insertStoryboard(
      live,
      {
        segments: [
          {
            title: `# ${tricky}`,
            shots: [take(`${tricky}\u0000\u0007\uFFFF\uD83D尾`, { dialogue: [`1（2s） ${tricky}`] })],
          },
        ],
        post: { title: `## ${tricky}`, body: `- ${tricky}\n---\n**1（2.0s）** 不是镜头`, tags: ['a*b*c'] },
      },
      15,
    )
    const read = readScriptDoc(live)
    expect(read.child(3).textContent).toBe(`## ${tricky}`)
    expect(read.child(5).textContent).toBe('---')
    const [only] = buildOutline(read, 15).segments[0]!.shots
    expect(only!.texts.visual).toEqual([`${tricky} 尾`])
    let marks = 0
    read.descendants((node) => void (marks += node.marks.length))
    expect(marks).toBe(0)

    const bare = (node: JSONContent): unknown => ({
      type: node.type,
      text: node.text,
      attrs: { ...node.attrs, id: null },
      content: node.content?.map(bare),
    })
    const markdown = exportMarkdown({ title: '剧本', defaultTarget: 15, doc: read.toJSON() as JSONContent })
    const again = scriptSchema.nodeFromJSON(importMarkdown(markdown).doc)
    expect(bare(again.toJSON() as JSONContent)).toEqual(bare(read.toJSON() as JSONContent))
  })

  it('原来的内容块一个都不动，别人同时在小故事里打的字不丢', () => {
    const { a, b, offline } = peers(story())
    const before = blocks(a)
    offline(() => {
      insertStoryboard(a, board('厨房'), 15)
      type(b, () => blocks(b)[0]!.get(0) as Y.XmlText, '还下着雪。')
      type(b, () => blocks(b)[1]!.get(0) as Y.XmlText, '掉出一个小汤圆。')
    })
    expect(blocks(a).slice(0, 2)).toEqual(before)
    expect(readScriptDoc(a).toJSON()).toEqual(readScriptDoc(b).toJSON())
    expect(textOf(partsOf(readScriptDoc(b)).story)).toBe('小兔子在拆快递。还下着雪。\n云朵翻了个身。掉出一个小汤圆。')
  })

  it('放进各种剧本里，原来的一个字都不变', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const live = createScriptDoc(randomScript(seed).doc)
      const before = readScriptDoc(live).children.map((node) => node.toJSON() as unknown)
      const names = blocks(live).map(({ nodeName }) => nodeName)
      insertStoryboard(live, board('厨房', '客厅'), 15)
      const after = readScriptDoc(live)
      after.check()
      const json = after.children.map((node) => node.toJSON() as unknown)
      const found = names.findIndex((name) => name === 'segment' || name === 'shot')
      const first = found === -1 ? names.length : found
      const intro = 5
      expect(json.slice(0, first), `种子 ${seed}`).toEqual(before.slice(0, first))
      expect(json.slice(first + intro, intro + before.length), `种子 ${seed}`).toEqual(before.slice(first))
      expect(json, `种子 ${seed}`).toHaveLength(before.length + intro + 6)
      const own = ids(live).filter(Boolean)
      expect(new Set(own).size, `种子 ${seed}`).toBe(own.length)
    }
  })

  it('删掉任意一格，文案都还在', () => {
    for (const gone of [0, 1, 2]) {
      const live = story()
      insertStoryboard(live, board('一', '二', '三'), 15)
      const names = blocks(live).map(({ nodeName }) => nodeName)
      const starts = names.flatMap((name, i) => (name === 'segment' ? [i] : []))
      const end = starts[gone + 1] ?? names.length
      removeBlocks(
        contentOf(live),
        Array.from({ length: end - starts[gone]! }, (_, i) => starts[gone]! + i),
      )
      expect(textOf(partsOf(readScriptDoc(live)).post!)).toBe('好运来了\n第一句。\n第二句。\n#清河小馆 #小汤圆')
    }
  })
})

it('一段普通文字变成正文：一行一段，里面的 Markdown 和网页代码不起作用', () => {
  const text =
    '# 晒出**年终总结**\r\n\n来源：抖音\n原文：https://example.com/a_b_c\n小故事：<b>小兔子</b>\u0000在拆快递。\n\n'
  const ydoc = createScriptDoc(plainDoc(text))
  expect(plain(ydoc)).toEqual([
    ['paragraph', '# 晒出**年终总结**'],
    ['paragraph', '来源：抖音'],
    ['paragraph', '原文：https://example.com/a_b_c'],
    ['paragraph', '小故事：<b>小兔子</b> 在拆快递。'],
  ])
  expect(new Set(ids(ydoc)).size).toBe(4)
})
