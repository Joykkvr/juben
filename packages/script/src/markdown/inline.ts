import type { JSONContent } from '@tiptap/core'

/**
 * 行内文字和 Markdown 互转。没有用现成组件，因为它们会改动原文：
 * 丢掉图片地址、把 < 写成 &lt;、「**“你好”**他说」认不出加粗。
 * 认不出的写法一律当普通文字原样保留。
 */

interface Style {
  bold?: true
  italic?: true
  strike?: true
  code?: true
  href?: string
}
interface Run extends Style {
  text: string
}

/** field：镜里的文字，只有加粗和斜体。note：说明文字，另有删除线、代码、链接和换行。 */
export type InlineMode = 'field' | 'note'

// 半角标点，加上镜头标记和「镜头：」里会用到的全角括号、全角冒号。
const ESCAPABLE = /[!-/:-@[-`{-~（：]/
const LINK = /^\[((?:\\.|[^[\]\\\n])+)\]\(([^\s()]+)\)/

function codeSpanEnd(src: string, from: number, ticks: string): number {
  for (let k = src.indexOf(ticks, from); k !== -1; k = src.indexOf(ticks, k + 1)) {
    let end = k
    while (src[end] === '`') end += 1
    if (end - k === ticks.length) return k
    k = end
  }
  return -1
}

/** 从 from 开始找 delimiter 的收尾位置，找不到返回 -1。 */
function closingAt(src: string, from: number, delimiter: string, mode: InlineMode): number {
  if (from >= src.length || /\s/.test(src[from]!)) return -1
  let nestedBold = false
  let nestedItalic = false
  let k = from
  while (k < src.length) {
    if (src[k] === '\\') {
      k += 2
      continue
    }
    if (mode === 'note' && src[k] === '`') {
      const ticks = /^`+/.exec(src.slice(k))![0]
      const end = codeSpanEnd(src, k + ticks.length, ticks)
      k = end === -1 ? k + ticks.length : end + ticks.length
      continue
    }
    const canClose = k > from && !/\s/.test(src[k - 1]!)
    if (delimiter === '~~') {
      if (canClose && src.startsWith('~~', k)) return k
      k += 1
      continue
    }
    if (src[k] !== '*') {
      k += 1
      continue
    }
    let stars = 1
    while (src[k + stars] === '*') stars += 1
    if (delimiter === '***') return canClose && stars >= 3 ? k : -1
    if (delimiter === '**') {
      if (stars === 1) nestedItalic = !nestedItalic
      else if (canClose) return stars >= 3 && nestedItalic ? k + 1 : k
    } else {
      if (stars === 2) nestedBold = !nestedBold
      else if (canClose) return stars >= 3 && nestedBold ? k + 2 : k
    }
    k += stars
  }
  return -1
}

const DELIMITERS: [string, Style][] = [
  ['***', { bold: true, italic: true }],
  ['**', { bold: true }],
  ['*', { italic: true }],
  ['~~', { strike: true }],
]

function parseRuns(src: string, style: Style, mode: InlineMode, out: Run[]): void {
  let plain = ''
  const flush = () => {
    if (plain) out.push({ ...style, text: plain })
    plain = ''
  }
  let i = 0
  scan: while (i < src.length) {
    const ch = src[i]!
    if (ch === '\\' && ESCAPABLE.test(src[i + 1] ?? '')) {
      plain += src[i + 1]
      i += 2
      continue
    }
    if (mode === 'note') {
      if (ch === '`') {
        const ticks = /^`+/.exec(src.slice(i))![0]
        const end = codeSpanEnd(src, i + ticks.length, ticks)
        if (end !== -1) {
          flush()
          const inner = src.slice(i + ticks.length, end)
          const padded = /^ .*[^ ].* $/s.test(inner)
          out.push({ ...style, code: true, text: padded ? inner.slice(1, -1) : inner })
          i = end + ticks.length
        } else {
          plain += ticks
          i += ticks.length
        }
        continue
      }
      // 图片不支持，整段当文字保留，地址才不会丢。
      if (ch === '!' && src[i + 1] === '[') {
        plain += '!['
        i += 2
        continue
      }
      const link = ch === '[' ? LINK.exec(src.slice(i)) : null
      if (link) {
        flush()
        parseRuns(link[1]!, { ...style, href: link[2]! }, mode, out)
        i += link[0].length
        continue
      }
    }
    for (const [delimiter, added] of DELIMITERS) {
      if (!src.startsWith(delimiter, i) || (added.strike && mode === 'field')) continue
      const end = closingAt(src, i + delimiter.length, delimiter, mode)
      if (end === -1) continue
      flush()
      parseRuns(src.slice(i + delimiter.length, end), { ...style, ...added }, mode, out)
      i = end + delimiter.length
      continue scan
    }
    plain += ch
    i += 1
  }
  flush()
}

function toNodes(runs: Run[]): JSONContent[] {
  const nodes: JSONContent[] = []
  for (const { text, ...style } of runs) {
    const marks: JSONContent['marks'] = []
    if (style.href) marks.push({ type: 'link', attrs: { href: style.href } })
    if (style.bold) marks.push({ type: 'bold' })
    // 代码不能和斜体、删除线叠加，这是编辑器的规则。
    if (style.code) nodes.push({ type: 'text', text, marks: [{ type: 'code' }] })
    else {
      if (style.italic) marks.push({ type: 'italic' })
      if (style.strike) marks.push({ type: 'strike' })
      text.split('\n').forEach((line, index) => {
        if (index > 0) nodes.push({ type: 'hardBreak' })
        if (line) nodes.push(marks.length > 0 ? { type: 'text', text: line, marks } : { type: 'text', text: line })
      })
    }
  }
  return nodes
}

export function parseInline(src: string, mode: InlineMode): JSONContent[] {
  const runs: Run[] = []
  parseRuns(src, {}, mode, runs)
  return toNodes(runs)
}

/** 去掉所有格式，只留文字。 */
export function plainText(src: string): string {
  return parseInline(src, 'field')
    .map((node) => node.text ?? '')
    .join('')
}
