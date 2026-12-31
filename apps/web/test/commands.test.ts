import { buildOutline, FIELD_KINDS, scriptSchema } from '@juben/script'
import type { FieldKind } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import type { Command, Transaction } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import {
  backspace,
  enter,
  forwardDelete,
  headingToSegment,
  moveCell,
  newSegment,
  nextShot,
  toShots,
  whyNotToShots,
} from '../src/script/editor/commands.ts'

const { nodes } = scriptSchema
const words = (value: string) => (value ? [scriptSchema.text(value)] : [])
const p = (value: string) => nodes.paragraph!.create({ id: `p-${value}` }, words(value))
const seg = (value: string) => nodes.segment!.create({ id: value }, words(value))
const field = (kind: FieldKind, value: string) => nodes.field!.create({ kind }, words(value))
const shot = (id: string, ...content: PMNode[]) => nodes.shot!.create({ id, seconds: 2, size: '特写' }, content)

/** 用 | 标出光标，用两个 | 标出选区。 */
function open(...content: PMNode[]): EditorState {
  const doc = nodes.doc!.create(null, content)
  const marks: number[] = []
  doc.descendants((node, pos) => {
    if (node.isText) for (let i = 0; i < node.text!.length; i++) if (node.text![i] === '|') marks.push(pos + i)
  })
  let state = EditorState.create({ doc })
  const tr = state.tr
  for (const mark of marks.toReversed()) tr.delete(mark, mark + 1)
  const [from, to] = marks.map((mark, i) => mark - i)
  state = state.apply(tr)
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from!, to ?? from)))
}

function run(state: EditorState, command: Command): EditorState {
  let next: Transaction | null = null
  expect(command(state, (tr) => (next = tr))).toBe(true)
  const applied = next ? state.apply(next) : state
  applied.doc.check()
  return applied
}

const SHORT = { visual: '画', camera: '镜', angle: '角', look: '光', sound: '音', dialogue: '白', note: '注' }
/** 把文档写成好读的样子，光标处标 |。 */
function show({ doc, selection }: EditorState): string[] {
  const at = (node: PMNode, pos: number) => {
    const inside = selection.from - pos - 1
    const text = node.textContent
    return inside >= 0 && inside <= node.content.size ? `${text.slice(0, inside)}|${text.slice(inside)}` : text
  }
  const lines: string[] = []
  doc.forEach((node, pos) => {
    if (node.type.name !== 'shot') return lines.push(`${node.type.name}:${at(node, pos)}`)
    const parts: string[] = []
    node.forEach((child, offset) =>
      parts.push(`${SHORT[child.attrs.kind as FieldKind]}(${at(child, pos + 1 + offset)})`),
    )
    return lines.push(`${node.attrs.id ?? '新'} ${node.attrs.size ?? ''}${node.attrs.seconds ?? ''} ${parts.join('')}`)
  })
  return lines
}

describe('回车', () => {
  it('在同一类里另起一段', () => {
    const state = open(shot('a', field('camera', '推近|停住')))
    expect(show(run(state, enter))).toEqual(['a 特写2 镜(推近)镜(|停住)'])
  })

  it('在空段上再按一次新建下一镜，多出来的空段去掉', () => {
    const state = open(shot('a', field('visual', '门开了|'), field('camera', '')), p('后面'))
    const twice = run(run(state, enter), enter)
    expect(show(twice)).toEqual(['a 特写2 画(门开了)镜()', '新  画(|)镜()音()', 'paragraph:后面'])
  })

  it('格标题上回车，在下面新建一镜', () => {
    expect(show(run(open(seg('A · 出门|')), enter))).toEqual(['segment:A · 出门', '新  画(|)镜()音()'])
  })

  it('普通段落里不插手，Ctrl 加回车随时新建一镜', () => {
    const state = open(p('一段|话'), p('后面'))
    expect(enter(state)).toBe(false)
    expect(show(run(state, nextShot))).toEqual(['paragraph:一段话', '新  画(|)镜()音()', 'paragraph:后面'])
  })
})

describe('退格和向前删除', () => {
  const two = () => shot('a', field('visual', '一'), field('camera', '推'), field('visual', '|二'))

  it('和同一类的上一段合并，中间隔着别的类也一样', () => {
    expect(show(run(open(two()), backspace('table')))).toEqual(['a 特写2 画(一|二)镜(推)'])
    const state = open(shot('a', field('visual', '一|'), field('camera', '推'), field('visual', '二')))
    expect(show(run(state, forwardDelete))).toEqual(['a 特写2 画(一|二)镜(推)'])
  })

  it('上一段是别的类：剧本视图里先变成那一类，分镜表里不跨列', () => {
    const state = open(shot('a', field('visual', '一'), field('camera', '|推')))
    expect(show(run(state, backspace('script')))).toEqual(['a 特写2 画(一)画(|推)'])
    expect(show(run(state, backspace('table')))).toEqual(['a 特写2 画(一)镜(|推)'])
  })

  it('整镜都空才删掉这一镜，有内容时不动', () => {
    const blank = open(p('前面'), shot('a', field('visual', '|'), field('camera', '')))
    expect(show(run(blank, backspace('table')))).toEqual(['paragraph:前面|'])
    const filled = open(p('前面'), shot('a', field('visual', '|'), field('camera', '推')))
    expect(show(run(filled, backspace('table')))).toEqual(['paragraph:前面', 'a 特写2 画(|)镜(推)'])
  })

  it('有字的格标题开头退格不动，空标题才删掉', () => {
    expect(show(run(open(p('前'), seg('|A')), backspace('script')))).toEqual(['paragraph:前', 'segment:|A'])
    expect(show(run(open(p('前'), seg('|')), backspace('script')))).toEqual(['paragraph:前|'])
  })
})

describe('切成镜头', () => {
  it('光标所在的段落变成一镜，沿用段落编号', () => {
    expect(show(run(open(p('门|开了')), toShots))).toEqual(['p-门|开了  画(|门开了)镜()音()'])
  })

  it('选中多段，每段一镜；空段和没选到文字的段落不动', () => {
    const state = open(p('一|段'), p(''), p('二段'), p('|三段'))
    expect(show(run(state, toShots)).map((line) => line.replace(/^p-\S+/, 'p'))).toEqual([
      'p  画(|一段)镜()音()',
      'paragraph:',
      'p  画(二段)镜()音()',
      'paragraph:三段',
    ])
  })

  it('从画面中间分成两镜：前一镜保留编号、时长、景别和其他文字，后一镜只拿走后半段画面', () => {
    const state = open(
      shot('a', field('visual', '门开了。|他走出来。'), field('camera', '推近'), field('visual', '天黑了。')),
    )
    const after = run(state, toShots)
    expect(show(after)).toEqual(['a 特写2 画(门开了。)镜(推近)', '新  画(|他走出来。)画(天黑了。)镜()音()'])
    expect(buildOutline(after.doc, 15).shotCount).toBe(2)
  })

  it('不能切的时候说明原因', () => {
    expect(whyNotToShots(open(shot('a', field('camera', '推|近'))))).toContain('画面文字中间')
    expect(whyNotToShots(open(seg('A|')))).toContain('先选中')
  })
})

describe('格', () => {
  it('标题设为格', () => {
    const heading = nodes.heading!.create({ level: 2, id: 'h' }, words('B · 回|家'))
    expect(show(run(open(heading), headingToSegment))).toEqual(['segment:B · 回|家'])
  })

  it('新建一格放在当前这一格的后面', () => {
    const state = open(
      seg('A'),
      shot('a', field('visual', '一|')),
      p('说明'),
      seg('B'),
      shot('b', field('visual', '二')),
    )
    expect(show(run(state, newSegment)).slice(2, 5)).toEqual(['paragraph:说明', 'segment:|', '新  画()镜()音()'])
  })
})

describe('Tab 换单元格', () => {
  const kinds: FieldKind[] = ['visual', 'camera', 'sound', 'note']
  const pair = (text: string) =>
    open(shot('a', field('visual', text), field('note', '注')), p('说明'), shot('b', field('visual', '二')))

  it('到下一列，没有那一类就现建一段，跳过隐藏的列', () => {
    let state = pair('一|')
    const step = (direction: 1 | -1) => {
      const result = moveCell(state, kinds, direction)
      expect(result).toHaveProperty('tr')
      state = state.apply((result as { tr: Transaction }).tr)
    }
    step(1)
    expect(show(state)[0]).toBe('a 特写2 画(一)镜(|)注(注)')
    step(1)
    step(1)
    expect(show(state)[0]).toBe('a 特写2 画(一)镜()音()注(注|)')
    step(-1)
    expect(show(state)[0]).toBe('a 特写2 画(一)镜()音(|)注(注)')
  })

  it('以前的镜没有镜头角度和光影：走到那一列现建一段，排在镜头后面、音效前面', () => {
    const old = open(shot('a', field('visual', '一'), field('camera', '推|'), field('sound', '静')))
    const angle = moveCell(old, FIELD_KINDS, 1) as { tr: Transaction }
    const state = old.apply(angle.tr)
    expect(show(state)).toEqual(['a 特写2 画(一)镜(推)角(|)音(静)'])
    const look = moveCell(state, FIELD_KINDS, 1) as { tr: Transaction }
    expect(show(state.apply(look.tr))).toEqual(['a 特写2 画(一)镜(推)角()光(|)音(静)'])
  })

  it('最后一列往后到下一镜的景别，第一列往前到时长', () => {
    const last = open(shot('a', field('note', '注|')), p('说明'), shot('b', field('visual', '二')))
    expect(moveCell(last, kinds, 1)).toEqual({ head: { shotPos: 9, control: 'size' } })
    expect(moveCell(pair('一|'), kinds, -1)).toEqual({ head: { shotPos: 0, control: 'seconds' } })
    expect(moveCell(open(shot('a', field('note', '注|'))), kinds, 1)).toEqual({})
    expect(moveCell(open(p('普通|段落')), kinds, 1)).toBeNull()
  })
})
