import type { JSONContent } from '@tiptap/core'
import { FIELD_KINDS, SHOT_SIZES } from '../src/index.ts'
import { docJSON, field, h, p, segment, shot, text } from './build.ts'

/** 固定种子的随机数，出错时能用同一个种子重现。 */
export function random(seed: number) {
  let state = seed * 2654435761
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// 专挑会被误认的写法。
const PIECES = [
  '它站着',
  '中景。',
  '特写',
  '“你好”',
  '，',
  '。',
  ' ',
  '镜头：',
  '音效：',
  '备注:',
  '镜头角度：',
  '光影/滤镜/风格：',
  '风格:',
  '目标时长：12s',
  '每格 9s',
  '1（2s）',
  '3(4秒)',
  '**',
  '*',
  '***',
  '~~',
  '`',
  '``',
  '\\',
  '\\*',
  '# ',
  '## A · ',
  '- ',
  '+ ',
  '1. ',
  '2) ',
  '> ',
  '|',
  '--',
  '---',
  '===',
  '[甲](乙)',
  '![图](a.png)',
  '[^1]: 注',
  '<b>',
  '&lt;',
  '{name}',
  '_',
  'https://a.cn/b_c',
]

export function randomScript(seed: number) {
  const next = random(seed)
  const int = (max: number) => Math.floor(next() * max)
  const pick = <T>(items: readonly T[]): T => items[int(items.length)]!
  const words = (max: number) => Array.from({ length: 1 + int(max) }, () => pick(PIECES)).join('')
  const runs = (marks: string[]): JSONContent[] =>
    Array.from({ length: 1 + int(3) }, () => text(words(3), ...marks.filter(() => next() < 0.25)))
  const FIELD_MARKS = ['bold', 'italic']
  const NOTE_MARKS = ['bold', 'italic', 'strike']
  const note = () => p(runs(NOTE_MARKS))
  const item = (): JSONContent => ({
    type: 'listItem',
    content: [next() < 0.1 ? p([]) : note(), ...(next() < 0.2 ? [note()] : [])],
  })
  const cell = (type: string): JSONContent => ({ type, content: [next() < 0.2 ? p([]) : note()] })

  const block = (): JSONContent => {
    const kind = int(12)
    if (kind <= 4) {
      const seconds = next() < 0.8 ? (1 + int(80)) / 10 : null
      const size = next() < 0.5 ? pick(SHOT_SIZES) : null
      return shot(
        { seconds, size },
        ...Array.from({ length: int(5) }, () => field(pick(FIELD_KINDS), runs(FIELD_MARKS))),
      )
    }
    if (kind === 5) return segment(words(2), null, next() < 0.3 ? 5 + int(20) : null)
    if (kind === 6) return h(pick([1, 2, 3, 4]), words(2))
    if (kind === 7) return { type: 'bulletList', content: Array.from({ length: 1 + int(3) }, item) }
    if (kind === 8) return { type: 'orderedList', attrs: { start: 1 + int(4) }, content: [item(), item()] }
    if (kind === 9)
      return {
        type: 'blockquote',
        content: [note(), ...(next() < 0.3 ? [item()].map((x) => ({ type: 'bulletList', content: [x] })) : [])],
      }
    if (kind === 10 && next() < 0.5) {
      return {
        type: 'table',
        content: [
          { type: 'tableRow', content: [cell('tableHeader'), cell('tableHeader')] },
          { type: 'tableRow', content: [cell('tableCell'), cell('tableCell')] },
        ],
      }
    }
    if (kind === 11 && next() < 0.3) return { type: 'horizontalRule' }
    if (kind === 11 && next() < 0.3)
      return { type: 'codeBlock', attrs: { language: null }, content: [text(`${words(4)}\n${words(4)}`)] }
    return note()
  }
  return {
    title: `剧本${seed}`,
    defaultTarget: pick([15, 15, 12, 7.5]),
    doc: docJSON(...Array.from({ length: 1 + int(8) }, block)),
  }
}

/**
 * 去掉往返时允许变化的部分再比较：编号、空段落、首尾空格、空格上的格式、
 * 被降成三级的标题、等于默认值的目标时长。
 */
export function normalize(node: JSONContent, defaultTarget = 15): unknown {
  const inline = (content: JSONContent[] = []) => {
    const chars = content.flatMap((child) =>
      child.type === 'hardBreak'
        ? [['\n', '']]
        : [...(child.text ?? '')].map((ch) => [
            ch,
            /\s/.test(ch)
              ? ''
              : (child.marks ?? [])
                  .map((m) => m.type)
                  .sort()
                  .join('+'),
          ]),
    )
    while (chars.length > 0 && /\s/.test(chars[0]![0]!)) chars.shift()
    while (chars.length > 0 && /\s/.test(chars.at(-1)![0]!)) chars.pop()
    return chars.map(([ch, marks]) => (marks ? `${ch}⟨${marks}⟩` : ch)).join('')
  }
  const blocks = (content: JSONContent[] = []) =>
    content.map((child) => normalize(child, defaultTarget)).filter((value) => value !== null)
  switch (node.type) {
    case 'paragraph':
      return inline(node.content) || null
    case 'heading': {
      const level = Number(node.attrs!.level)
      return [`标题${level === 2 ? 3 : level}`, inline(node.content)]
    }
    case 'segment':
      return ['格', node.attrs!.targetSeconds ?? defaultTarget, inline(node.content)]
    case 'shot': {
      const fields = (node.content ?? [])
        .map((child) => [child.attrs!.kind, inline(child.content)])
        .filter(([, value]) => value)
      return ['镜', node.attrs!.seconds ?? null, node.attrs!.size ?? null, fields]
    }
    case 'codeBlock':
      return ['代码', (node.content ?? []).map((child) => child.text).join('')]
    default:
      return [node.type, ...(node.type === 'orderedList' ? [node.attrs?.start ?? 1] : []), ...blocks(node.content)]
  }
}
