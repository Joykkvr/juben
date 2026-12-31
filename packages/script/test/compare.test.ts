import { describe, expect, it } from 'vitest'
import { compareScripts, compareText, createScriptDoc, nearChanges, readScriptDoc } from '../src/index.ts'
import type { Change, TextPart } from '../src/index.ts'
import { doc, docJSON, field, h, image, p, segment, shot, text } from './build.ts'
import { random, randomScript } from './random.ts'

const SIGNS = { same: ['', ''], added: ['[+', ']'], removed: ['[-', ']'] } as const
const write = (parts: TextPart[]) => parts.map(({ type, text }) => SIGNS[type].join(text)).join('')

const KINDS = { added: '新增', removed: '删除', changed: '改动', same: '' }
const line = ({ title, kind, movedFrom, details, formatOnly, hint }: Change) =>
  [
    title,
    KINDS[kind],
    movedFrom && `从「${movedFrom}」移来`,
    formatOnly && '只改了格式',
    ...details.map(({ label, parts }) => `${label}：${write(parts)}`),
    hint && `（${hint}）`,
  ]
    .filter(Boolean)
    .join(' ')

/** 把对比结果写成一行行的字，好核对。 */
const compare = (before: Parameters<typeof doc>, after: Parameters<typeof doc>) => {
  const { groups, ...counts } = compareScripts(doc(...before), doc(...after))
  return {
    counts: Object.values(counts).join(' '),
    lines: groups.flatMap(({ title, changes }) => [`# ${title}`, ...changes.map(line)]),
  }
}

const s = (id: string, visual = id, seconds: number | null = 3) => shot({ id, seconds }, field('visual', visual))

describe('文字对比', () => {
  it.each([
    ['一样', '它站着', '它站着', '它站着'],
    ['加一个字', '它站着', '它站着看', '它站着[+看]'],
    [
      '换几个字',
      '它慢慢地走过去，回头看了一眼',
      '它飞快地跑过去，回头看了一眼',
      '它[-慢慢地走][+飞快地跑]过去，回头看了一眼',
    ],
    ['全换了', '甲乙丙', '丁戊', '[-甲乙丙][+丁戊]'],
    ['从空的开始', '', '新写的', '[+新写的]'],
    ['清空', '旧的', '', '[-旧的]'],
    ['表情不切开', '看😀', '看😁', '看[-😀][+😁]'],
  ])('%s', (_name, before, after, expected) => {
    expect(write(compareText(before, after))).toBe(expected)
  })

  it('很长的两段完全不同的文字也不会卡住', () => {
    const long = (from: number) =>
      Array.from({ length: 20_000 }, (_, i) => String.fromCharCode(from + (i % 5000))).join('')
    const parts = compareText(long(0x4e00), long(0x6500))
    expect(parts.map(({ type }) => type)).toEqual(['removed', 'added'])
  })
})

describe('按镜对比', () => {
  it('新增、删除、改动、移动各写在自己的位置上', () => {
    const before = [segment('A', 'A'), s('甲'), s('乙'), s('丙'), s('丁')]
    const after = [segment('A', 'A'), s('丁'), s('甲'), s('新'), s('丙', '丙改了')]
    expect(compare(before, after)).toEqual({
      counts: '1 1 1 1',
      lines: [
        '# A',
        '第 1 镜 从「A · 第 4 镜」移来 （丁）',
        '第 2 镜 删除 时长：[-3 秒] 画面：[-乙]',
        '第 3 镜 新增 时长：[+3 秒] 画面：[+新]',
        '第 4 镜 改动 画面：丙[+改了]',
      ],
    })
  })

  it('时长、景别、参考图、各类文字分开写，没改的不写', () => {
    const before = shot(
      { id: '甲', seconds: 3, size: '中景' },
      image('图1'),
      image('图2'),
      field('visual', '它站着'),
      field('camera', '固定'),
      field('angle', '平视'),
      field('sound', '风声'),
      field('sound', '脚步'),
    )
    const after = shot(
      { id: '甲', seconds: null, size: '特写' },
      image('图2'),
      image('图3'),
      image('图4'),
      field('visual', '它站着'),
      field('camera', '缓慢推近'),
      field('angle', '俯拍'),
      field('look', '暖光'),
      field('sound', '风声'),
      field('dialogue', '喂'),
    )
    expect(compare([before], [after]).lines).toEqual([
      '# 开头',
      '第 1 镜 改动 时长：[-3 秒][+没填] 景别：[-中景][+特写] 参考图：加了 2 张，去掉 1 张 镜头：[-固定][+缓慢推近] 镜头角度：[-平视][+俯拍] 光影/滤镜/风格：[+暖光] 音效：风声[-\n脚步] 对白：[+喂]',
    ])
    const swapped = shot({ id: '甲', seconds: 3, size: '中景' }, image('图2'), image('图1'), field('visual', '它站着'))
    const original = shot({ id: '甲', seconds: 3, size: '中景' }, image('图1'), image('图2'), field('visual', '它站着'))
    expect(compare([original], [swapped]).lines).toEqual(['# 开头', '第 1 镜 改动 参考图：换了顺序 （它站着）'])
    expect(compare([p('')], [original]).lines).toEqual([
      '# 开头',
      '第 1 镜 新增 时长：[+3 秒] 景别：[+中景] 参考图：[+2 张] 画面：[+它站着]',
    ])
  })

  it('整格移动只算格移动，里面的镜不算', () => {
    const [a, b, c] = [
      [segment('A', 'A'), s('甲'), s('乙')],
      [segment('B', 'B'), s('丙')],
      [segment('C', 'C'), s('丁')],
    ]
    expect(compare([...a, ...b, ...c], [...c, ...a, ...b])).toEqual({
      counts: '0 0 0 0',
      lines: ['# C', '格 从「第 3 格」移来'],
    })
  })

  it('中间插入一格、取消一格，里面的镜都没动', () => {
    const whole = [segment('A', 'A'), s('甲'), s('乙'), s('丙')]
    const split = [segment('A', 'A'), s('甲'), segment('B', 'B', 12), s('乙'), s('丙')]
    expect(compare(whole, split).lines).toEqual(['# B', '格 新增 标题：[+B] 目标时长：[+12 秒]'])
    expect(compare(split, whole).lines).toEqual(['# B', '格 删除 标题：[-B] 目标时长：[-12 秒]'])
  })

  it('换到别的格算移动；整格删掉时，格和镜单独写在一起，留在原来的位置', () => {
    const before = [segment('A', 'A'), s('甲'), segment('B', 'B'), s('乙'), s('丙'), segment('C', 'C'), s('丁')]
    const after = [segment('A', 'A'), s('甲'), segment('C', 'C'), s('丁'), s('丙')]
    expect(compare(before, after)).toEqual({
      counts: '0 1 1 0',
      lines: [
        '# B',
        '格 删除 标题：[-B]',
        '第 1 镜 删除 时长：[-3 秒] 画面：[-乙]',
        '# C',
        '第 2 镜 从「B · 第 2 镜」移来 （丙）',
      ],
    })
  })

  it('格的标题和目标时长', () => {
    const before = [segment('A · 白天', 'A', 12), segment('B', 'B')]
    const after = [segment('A · 夜晚', 'A'), segment('B', 'B', 9.5)]
    expect(compare(before, after).lines).toEqual([
      '# A · 夜晚',
      '格 改动 标题：A · [-白天][+夜晚] 目标时长：[-12 秒][+默认]',
      '# B',
      '格 改动 目标时长：[-默认][+9.5 秒]',
    ])
  })

  it('说明文字：改字、改格式、挪地方；空行不算', () => {
    const before = [p('第一段', '一'), p('第二段', '二'), segment('A', 'A'), s('甲'), p('镜后面的', '三')]
    const after = [
      p([text('第一'), text('段', 'bold')], '一'),
      p('', '空'),
      h(3, '第二段', '二'),
      p('', null),
      segment('A', 'A'),
      p('镜后面的', '三'),
      p('加的', '四'),
      s('甲'),
    ]
    // 标题换了类型但编号没变，还是同一块。
    expect(compare(before, after).lines).toEqual([
      '# 开头',
      '说明文字 改动 只改了格式 （第一段）',
      '说明文字 改动 只改了格式 （第二段）',
      '# A',
      '说明文字 从「A · 第 1 镜后面」移来 （镜后面的）',
      '说明文字 新增 文字：[+加的]',
    ])
  })

  it('列表开头加一条，还是同一个列表；表格和没有编号的代码块也能比', () => {
    const list = (...items: [string, string][]) => ({
      type: 'bulletList',
      content: items.map(([value, id]) => ({ type: 'listItem', content: [p(value, id)] })),
    })
    const table = (value: string) => ({
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(value, '格子')] }] }],
    })
    const code = (value: string) => ({ type: 'codeBlock', attrs: { language: null }, content: [text(value)] })
    const rule = { type: 'horizontalRule' }
    const before = [list(['一', 'l1'], ['二', 'l2']), table('红丝绒'), code('甲'), code('乙')]
    const after = [list(['零', 'l0'], ['一', 'l1'], ['二', 'l2']), table('蓝丝绒'), code('乙'), rule]
    expect(compare(before, after).lines).toEqual([
      '# 开头',
      '说明文字 改动 文字：[+零\n]一\n二',
      '说明文字 改动 文字：[-红][+蓝]丝绒',
      '说明文字 删除 文字：[-甲]',
      '分隔线 新增',
    ])
  })

  it('说明文字切成镜头：原来的字删掉，换成新的镜', () => {
    const before = [p('1（3s）它站着', 'x')]
    const after = [shot({ id: 'x', seconds: 3 }, field('visual', '它站着'))]
    expect(compare(before, after)).toEqual({
      counts: '1 0 0 0',
      lines: ['# 开头', '说明文字 删除 文字：[-1（3s）它站着]', '第 1 镜 新增 时长：[+3 秒] 画面：[+它站着]'],
    })
  })

  it('没有标题的格、空的镜也写得出来', () => {
    const after = [segment('', 'A'), shot({ id: '甲' })]
    expect(compare([p('')], after).lines).toEqual(['# 没有标题的格', '格 新增', '第 1 镜 新增'])
  })
})

/** 从一份内容随机改出另一份：删、换顺序、改字、改时长、插新的。 */
function shuffled(seed: number) {
  const next = random(seed + 5000)
  const read = (n: number) => readScriptDoc(createScriptDoc(randomScript(n).doc))
  const before = read(seed)
  const kept = before.children.filter(() => next() > 0.2)
  const moved = next() < 0.5 ? kept.map((node) => [next(), node] as const).sort((x, y) => x[0] - y[0]) : []
  const blocks = (moved.length > 0 ? moved.map(([, node]) => node) : kept).map((node) => {
    const json = node.toJSON() as { type: string; attrs?: Record<string, unknown> }
    if (json.type === 'shot' && next() < 0.3) json.attrs = { ...json.attrs, seconds: 9.9, size: '全景' }
    return json
  })
  const others = read(seed + 1000).children.slice(0, 2)
  blocks.splice(Math.floor(next() * (blocks.length + 1)), 0, ...others.map((node) => node.toJSON() as { type: string }))
  return { before, after: doc(...docJSON(...blocks).content!) }
}

it('随机改 300 次：增减对得上块数，每块只写一次，反过来比正好相反，自己和自己比没有变化', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const { before, after } = shuffled(seed)
    const count = (node: typeof before) =>
      node.children.filter(
        ({ type, textContent }) => /segment|shot|horizontalRule/.test(type.name) || textContent.trim() !== '',
      ).length
    const there = compareScripts(before, after)
    const back = compareScripts(after, before)
    const changes = there.groups.flatMap(({ changes }) => changes)
    const total = (kind: Change['kind'], of = changes) => of.filter((change) => change.kind === kind).length
    expect(total('added') - total('removed'), `种子 ${seed}`).toBe(count(after) - count(before))
    expect(new Set(changes.map(({ key }) => key)).size, `种子 ${seed}`).toBe(changes.length)
    expect([back.added, back.removed, back.moved, back.changed], `种子 ${seed}`).toEqual([
      there.removed,
      there.added,
      there.moved,
      there.changed,
    ])
    expect(compareScripts(after, after).groups, `种子 ${seed}`).toEqual([])
  }
})

it('没改的长段落只留改动旁边的字，短的和只有一段的原样显示', () => {
  const long = '好'.repeat(100)
  const near = '好'.repeat(30)
  const show = (before: string, after: string) => nearChanges(compareText(before, after)).map(({ text }) => text)
  expect(show(`${long}甲${long}乙${long}`, `${long}${long}乙丙${long}`)).toEqual([
    `…${near}`,
    '甲',
    `${near}…${near.slice(1)}乙`,
    '丙',
    `${near}…`,
  ])
  expect(show(`${'好'.repeat(60)}甲`, '好'.repeat(60))).toEqual(['好'.repeat(60), '甲'])
  expect(show(long, long)).toEqual([long])
})
