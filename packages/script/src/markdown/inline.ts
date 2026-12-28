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

/** 从 from 开始找 delimiter 的收尾位置。这里不能当开头时返回 -1，一直找到末尾都没有时返回末尾的位置。 */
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
  return src.length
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
  // 找到末尾都没有收尾的记号，后面再遇到就不用找了。不记住的话，几万个没收尾的 ** 要算很久。
  const unclosed = new Set<string>()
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
      if (!src.startsWith(delimiter, i) || (added.strike && mode === 'field') || unclosed.has(delimiter)) continue
      const end = closingAt(src, i + delimiter.length, delimiter, mode)
      if (end === src.length) unclosed.add(delimiter)
      if (end === -1 || end === src.length) continue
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
    // 代码不能和别的格式叠加，这是编辑器的规则。代码上有链接时留链接，地址才不会丢。
    if (style.code && !style.href) nodes.push({ type: 'text', text, marks: [{ type: 'code' }] })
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

/** 地址里的空格和括号会打断 [文字](地址)，换成百分号写法，打开的还是同一个地址。 */
function encodeHref(href: string): string {
  return href.replace(/[\s()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
}

function toRuns(content: JSONContent[] | undefined): Run[] {
  return (content ?? []).map((node) => {
    if (node.type === 'hardBreak') return { text: '\n' }
    const run: Run = { text: node.text ?? '' }
    for (const mark of node.marks ?? []) {
      if (mark.type === 'bold') run.bold = true
      if (mark.type === 'italic') run.italic = true
      if (mark.type === 'strike') run.strike = true
      if (mark.type === 'code') run.code = true
      if (mark.type === 'link' && mark.attrs?.href) run.href = encodeHref(String(mark.attrs.href))
    }
    return run
  })
}

const LAYERS = ['href', 'bold', 'italic', 'strike', 'code'] as const
const MARKERS = { bold: '**', italic: '*', strike: '~~' }

function render(runs: Run[], escape: boolean, layer = 0): string {
  const key = LAYERS[layer]
  if (!key) {
    const text = runs.map((run) => run.text).join('')
    return escape ? text.replace(/[\\*`[\]~]/g, '\\$&') : text
  }
  let out = ''
  for (let i = 0; i < runs.length;) {
    let end = i + 1
    while (end < runs.length && runs[end]![key] === runs[i]![key]) end += 1
    const group = runs.slice(i, end)
    const value = group[0]![key]
    i = end
    if (value === undefined) {
      out += render(group, escape, layer + 1)
    } else if (key === 'code') {
      const text = group.map((run) => run.text).join('')
      const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length))
      const ticks = '`'.repeat(longest + 1)
      const pad = /^`|`$|^ .* $/s.test(text) ? ' ' : ''
      out += ticks + pad + text + pad + ticks
    } else {
      // 「** 粗 **」这种首尾带空格的写法不成立，把空格挪到标记外面。
      const [, lead, body, tail] = /^(\s*)(.*?)(\s*)$/s.exec(render(group, escape, layer + 1))!
      const wrapped = key === 'href' ? `[${body}](${String(value)})` : MARKERS[key] + body + MARKERS[key]
      out += body ? lead + wrapped + tail : lead
    }
  }
  return out
}

/** 逐字列出文字和格式，用来比较两段内容是否一样。空格上的格式和每行首尾的空格看不出来，不比较。 */
function fingerprint(content: JSONContent[]): string {
  const chars = toRuns(content).flatMap(({ text, href, bold, italic, strike, code }) =>
    [...text].map((ch) =>
      /\s/.test(ch) ? ch : JSON.stringify([ch, href, bold, code ? 0 : italic, code ? 0 : strike, code]),
    ),
  )
  return chars
    .join('\uE000')
    .replace(/(?:\uE000?\s)*\n(?:\uE000?\s)*/g, '\n')
    .replace(/^[\s\uE000]+|[\s\uE000]+$/g, '')
}

export const sameInline = (a: JSONContent[], b: JSONContent[]): boolean => fingerprint(a) === fingerprint(b)

/**
 * 按优先顺序给出几种写法：不加转义的在前，加反斜杠的在后；
 * 都不行就依次放弃斜体、全部格式。最后一种只有文字，一定读得回来。
 */
export function* inlineCandidates(
  content: JSONContent[] | undefined,
): Generator<{ source: string; target: JSONContent[] }> {
  const runs = toRuns(content).filter((run) => run.text)
  const boldOnly = runs.map((run): Run => (run.bold ? { text: run.text, bold: true } : { text: run.text }))
  const plain = runs.map(({ text }) => ({ text }))
  for (const candidate of [runs, boldOnly, plain]) {
    const target = toNodes(candidate)
    yield { source: render(candidate, false), target }
    yield { source: render(candidate, true), target }
  }
}

/** 写成 Markdown，读回来和原来一样的写法才会被采用。文字永远保住。 */
export function serializeInline(content: JSONContent[] | undefined, mode: InlineMode): string {
  let last = ''
  for (const { source, target } of inlineCandidates(content)) {
    if (sameInline(parseInline(source, mode), target)) return source
    last = source
  }
  return last
}
