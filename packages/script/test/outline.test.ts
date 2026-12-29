import { describe, expect, it } from 'vitest'
import { buildOutline, concernsOf, detectSize, formatSeconds, formatTotal, newId, parseSeconds } from '../src/index.ts'
import { doc, field, image, p, segment, shot } from './build.ts'

describe('时长', () => {
  it('认得几种写法，保留一位小数', () => {
    expect(['3', '3.5', '3.5s', ' 3.5 秒 ', '2.25', '1.04'].map(parseSeconds)).toEqual([3, 3.5, 3.5, 3.5, 2.3, 1])
  })

  it('空白、0、负数、文字和离谱的数都不算', () => {
    expect(['', '0', '-1', '三秒', '3.5.1', '601', '0.04'].map(parseSeconds)).toEqual(Array(7).fill(null))
  })

  it('显示时去掉多余的 0，合计固定一位小数', () => {
    expect([formatSeconds(3), formatSeconds(3.5), formatTotal(150)]).toEqual(['3', '3.5', '15.0'])
  })
})

describe('景别识别', () => {
  it('先看画面第一句', () => {
    expect(detectSize('中近景。后面提到特写也不管。', '全景')).toBe('中近景')
  })

  it('画面第一句没有，再看镜头', () => {
    expect(detectSize('切到侧面。中景。', '特写，机位固定')).toBe('特写')
  })

  it('找不到或不唯一就留空', () => {
    expect(detectSize('它站着。', '机位固定')).toBeNull()
    expect(detectSize('从中景推到近景。', '特写')).toBeNull()
  })

  it('「大特写」不会认成「特写」，同一个词出现两次算一个', () => {
    expect(detectSize('大特写。', '')).toBe('大特写')
    expect(detectSize('中景，还是中景。', '')).toBe('中景')
  })
})

describe('统计', () => {
  const sample = doc(
    p('规格'),
    segment('A · 出门', 'a'),
    shot({ id: 's1', seconds: 7.7 }, field('visual', '甲'), field('camera', '低角度')),
    p('夹在中间的说明'),
    shot({ id: 's2', seconds: 7.3 }, field('visual', '乙'), field('visual', '丙'), image('img1')),
    segment('B · 归家', 'b', 12),
    shot({ id: 's3', seconds: 10 }),
    shot({ id: 's4' }),
  )

  it('每格的镜号从 1 开始，说明文字不影响编号', () => {
    const outline = buildOutline(sample, 15)
    expect(outline.segments.map((s) => s.shots.map((x) => [x.id, x.no]))).toEqual([
      [
        ['s1', 1],
        ['s2', 2],
      ],
      [
        ['s3', 1],
        ['s4', 2],
      ],
    ])
  })

  it('合计没有小数误差；没填时长的格单独标出来', () => {
    const [a, b] = buildOutline(sample, 15).segments
    expect([a!.totalTenths, a!.targetTenths, a!.status]).toEqual([150, 150, 'ok'])
    expect([b!.totalTenths, b!.targetTenths, b!.status, b!.missing]).toEqual([100, 120, 'missing', 1])
  })

  it('同类文字可以有多段，参考图按顺序列出', () => {
    const second = buildOutline(sample, 15).segments[0]!.shots[1]!
    expect(second.texts.visual).toEqual(['乙', '丙'])
    expect(second.images).toEqual(['img1'])
  })

  it('第一个格之前的镜归到「未分格」，但不算格数', () => {
    const outline = buildOutline(doc(shot({ id: 'x', seconds: 3 }), segment('A', 'a')), 15)
    expect(outline.segments.map((s) => [s.id, s.title, s.shots.length])).toEqual([
      [null, '未分格', 1],
      ['a', 'A', 0],
    ])
    expect([outline.segmentCount, outline.shotCount, outline.totalTenths]).toEqual([1, 1, 30])
  })

  it('不认识的类型按备注算，不丢文字', () => {
    const outline = buildOutline(doc(shot({ id: 'x' }, field('将来的类型', '内容'))), 15)
    expect(outline.segments[0]!.shots[0]!.texts.note).toEqual(['内容'])
  })
})

it('编号不重复，只含小写字母和数字', () => {
  const ids = new Set(Array.from({ length: 2000 }, newId))
  expect(ids.size).toBe(2000)
  expect([...ids].every((id) => /^[0-9a-z]{16}$/.test(id))).toBe(true)
})

it('提交前要提醒的：合计不对的格、没填时长的镜、画面为空的镜，按先后排', () => {
  const script = doc(
    shot({ id: '散', seconds: null }, field('visual', '还没分格')),
    segment('A · 白天', 'A', 5),
    shot({ id: '甲', seconds: 3 }, field('visual', '它站着')),
    shot({ id: '乙', seconds: 3 }, field('visual', '  '), field('sound', '风声')),
    segment('', 'B', 5),
    shot({ id: '丙', seconds: null }, field('visual', '')),
    segment('C', 'C', 3),
    shot({ id: '丁', seconds: 3 }, field('visual', '没问题')),
    segment('空的格', 'D'),
  )
  expect(concernsOf(buildOutline(script, 15)).map(({ id, name, problem }) => `${id} ${name}：${problem}`)).toEqual([
    '散 未分格 · 第 1 镜：没填时长',
    'A A · 白天：合计 6.0 秒，目标 5.0 秒',
    '乙 A · 白天 · 第 2 镜：画面是空的',
    '丙 没有标题的格 · 第 1 镜：没填时长，画面是空的',
  ])
})
