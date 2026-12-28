import type { JSONContent } from '@tiptap/core'
import { Lexer, Tokenizer } from 'marked'
import type { Token, Tokens } from 'marked'
import { inlineCandidates, parseInline, sameInline, serializeInline } from './inline.ts'
import { isRule, matchShotMarker } from './syntax.ts'

/** 说明文字和 Markdown 互转。marked 只用来分块，行内文字由 inline.ts 处理。 */

const paragraph = (content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })

const richParagraph = (source: string): JSONContent =>
  paragraph(
    parseInline(
      source
        .trim()
        .replace(/[ \t]+$/gm, '')
        .replace(/^[ \t]+/gm, ''),
      'note',
    ),
  )

/** 认不出的块（例如网页标签）按普通文字保留。 */
function literalParagraph(source: string): JSONContent {
  const content: JSONContent[] = []
  source
    .trim()
    .split('\n')
    .forEach((line, index) => {
      if (index > 0) content.push({ type: 'hardBreak' })
      if (line.trim()) content.push({ type: 'text', text: line.trim() })
    })
  return paragraph(content)
}

function parseListItem(item: Tokens.ListItem): JSONContent {
  const blocks = parseBlocks(item.tokens)
  if (blocks[0]?.type !== 'paragraph') blocks.unshift(paragraph([]))
  if (item.task) {
    // 编辑器没有待办列表，把勾选框当文字留下。
    const box = { type: 'text', text: item.checked ? '[x] ' : '[ ] ' }
    blocks[0] = paragraph([box, ...(blocks[0]!.content ?? [])])
  }
  return { type: 'listItem', content: blocks }
}

/** 按竖线拆开一行表格，\| 是格子里的竖线。marked 拆的不能用：比表头多出来的格子它直接丢掉。 */
function splitRow(line: string): string[] {
  const cells = line.trim().split(/(?<=(?:^|[^\\])(?:\\\\)*)\|/)
  if (!cells[0]!.trim()) cells.shift()
  if (cells.length > 0 && !cells.at(-1)!.trim()) cells.pop()
  return cells.map((cell) => cell.replace(/\\\|/g, '|'))
}

function parseTable(table: Tokens.Table): JSONContent {
  const [header = [], , ...body] = table.raw.trim().split('\n').map(splitRow)
  const width = body.reduce((most, cells) => Math.max(most, cells.length), header.length)
  const row = (type: 'tableHeader' | 'tableCell', cells: string[]): JSONContent => ({
    type: 'tableRow',
    content: Array.from({ length: width }, (_, index) => ({
      type,
      attrs: { align: table.align[index] ?? null },
      content: [richParagraph((cells[index] ?? '').replace(/<br\s*\/?>/gi, '\n'))],
    })),
  })
  return { type: 'table', content: [row('tableHeader', header), ...body.map((cells) => row('tableCell', cells))] }
}

function parseBlocks(tokens: Token[]): JSONContent[] {
  return tokens.flatMap((token): JSONContent[] => {
    switch (token.type) {
      case 'space':
      case 'checkbox':
        return []
      case 'heading': {
        const { depth, text } = token as Tokens.Heading
        return [{ type: 'heading', attrs: { level: Math.min(depth, 4) }, content: parseInline(text, 'note') }]
      }
      case 'hr':
        return [{ type: 'horizontalRule' }]
      case 'blockquote': {
        const content = parseBlocks((token as Tokens.Blockquote).tokens)
        return [{ type: 'blockquote', content: content.length > 0 ? content : [paragraph([])] }]
      }
      case 'list': {
        const { ordered, start, items } = token as Tokens.List
        const content = items.map(parseListItem)
        return ordered
          ? [{ type: 'orderedList', attrs: { start: Number(start) || 1 }, content }]
          : [{ type: 'bulletList', content }]
      }
      case 'code': {
        const { text, lang, codeBlockStyle } = token as Tokens.Code
        // 剧本里行首空四格是段落缩进，不是代码。
        if (codeBlockStyle === 'indented') return [richParagraph(text)]
        const content = text ? [{ type: 'text', text }] : []
        return [{ type: 'codeBlock', attrs: { language: lang || null }, content }]
      }
      case 'table':
        return [parseTable(token as Tokens.Table)]
      case 'paragraph':
      case 'text':
        return [richParagraph((token as Tokens.Text).text)]
      default:
        return [literalParagraph(token.raw)]
    }
  })
}

// 一行开头连着 10 个以上的 > 或 -，多半是当分隔线画的。
const PILED_UP = /^ {0,3}(?:(?:>|(?:[-+*]|\d{1,9}[.)])[ \t])[ \t]*){10,}.*(?:\n|$)/

class NotesTokenizer extends Tokenizer {
  /** 不单独识别「[1]: 地址」这种定义：marked 会把重复的定义直接丢掉。当普通段落就不会丢。 */
  override def(): undefined {
    return undefined
  }
  override blockquote(src: string): Tokens.Blockquote | undefined {
    return this.pileUp<Tokens.Blockquote>(src) ?? super.blockquote(src)
  }
  override list(src: string): Tokens.List | undefined {
    return this.pileUp<Tokens.List>(src) ?? super.list(src)
  }
  /** 整行当文字留下。真的一层套一层，几千个会让程序出错。 */
  private pileUp<T extends Token>(src: string): T | undefined {
    const raw = PILED_UP.exec(src)?.[0]
    return raw === undefined ? undefined : ({ type: 'pileUp', raw, text: raw } as unknown as T)
  }
}

export function parseNotes(markdown: string): JSONContent[] {
  return parseBlocks(new Lexer({ gfm: true, tokenizer: new NotesTokenizer() }).blockTokens(markdown, []))
}

/** 行首的符号会让这一行变成标题、列表、引用等，前面加反斜杠。 */
function escapeLineStart(line: string): string {
  const numbered = line.replace(/^(\d+)([.)])/, '$1\\$2')
  return numbered === line ? line.replace(/^[#>+\-=|~`*_<[]/, '\\$&') : numbered
}

/** 说明文字里碰巧和镜头标记、目标时长行一样的内容，加反斜杠避免被认成它们。 */
const escapeMarker = (line: string): string =>
  matchShotMarker(line) ? line.replace(/[（(]/, '\\$&') : line.replace(/^((?:默认)?目标时长)([：:])/, '$1\\$2')

/** 一段文字不能被读成标题、列表、引用或别的块，否则就换下一种写法。 */
function serializeParagraph(node: JSONContent): string {
  let last = ''
  for (const { source, target } of inlineCandidates(node.content)) {
    const lines = source
      .split('\n')
      .map((line) => escapeMarker(line.trim()))
      .filter(Boolean)
    for (const candidate of [lines, lines.map(escapeLineStart)]) {
      last = candidate.join('\n')
      const back = parseNotes(last)
      if (back.length === 0 && target.length === 0) return ''
      if (back.length === 1 && back[0]!.type === 'paragraph' && sameInline(back[0]!.content ?? [], target)) return last
    }
  }
  return last
}

function serializeHeading(node: JSONContent): string {
  const marks = '#'.repeat(Number(node.attrs?.level) || 1)
  const title = serializeInline(node.content, 'note')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
  return `${marks} ${title.replace(/(#+)$/, '\\$1')}`.trim()
}

const indent = (source: string, width: number): string => source.replace(/\n(?=[^\n])/g, `\n${' '.repeat(width)}`)

const hasText = (node: JSONContent): boolean => Boolean(node.text?.trim()) || (node.content ?? []).some(hasText)

function serializeList(node: JSONContent, alternate: boolean): string {
  const from = Number(node.attrs?.start) || 1
  return (node.content ?? [])
    .map((item, index) => {
      const marker = node.type === 'orderedList' ? `${from + index}${alternate ? ')' : '.'}` : alternate ? '+' : '-'
      // 「- 」后面直接空行会让这一项断开，所以跳过开头的空段落。
      const blocks = item.content ?? []
      const start = blocks.findIndex((block) => block.type !== 'paragraph' || hasText(block))
      const [first, ...rest] = start === -1 ? [] : blocks.slice(start)
      const text = first ? serializeBlock(first, false) : ''
      const head = isRule(`${marker} ${text}`) ? `\\${text}` : text
      const body = serializeNotes(rest)
      const nested = rest[0]?.type === 'bulletList' || rest[0]?.type === 'orderedList'
      const source = body ? `${head}${nested ? '\n' : '\n\n'}${body}` : head
      return `${marker} ${indent(source, marker.length + 1)}`.trimEnd()
    })
    .join('\n')
}

function serializeTable(node: JSONContent): string {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => ({
      align: cell.attrs?.align as string | null | undefined,
      source: (cell.content ?? [])
        .map((block) =>
          block.type === 'paragraph' ? serializeInline(block.content, 'note') : serializeBlock(block, false),
        )
        .filter(Boolean)
        .join('\n')
        .replace(/\s*\n\s*/g, '<br>')
        .replace(/\|/g, '\\|'),
    })),
  )
  const width = Math.max(0, ...rows.map((row) => row.length))
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  const cellsOf = (row: (typeof rows)[number]) => Array.from({ length: width }, (_, index) => row[index]?.source ?? '')
  const rule = Array.from({ length: width }, (_, index) => {
    const align = rows[0]?.[index]?.align
    return align === 'center' ? ':-:' : align === 'right' ? '--:' : align === 'left' ? ':--' : '---'
  })
  const [header = [], ...body] = rows
  return [line(cellsOf(header)), line(rule), ...body.map((row) => line(cellsOf(row)))].join('\n')
}

function serializeBlock(node: JSONContent, alternate: boolean): string {
  switch (node.type) {
    case 'heading':
      return serializeHeading(node)
    case 'horizontalRule':
      return '---'
    case 'blockquote':
      return serializeNotes(node.content ?? [])
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n')
    case 'bulletList':
    case 'orderedList':
      return serializeList(node, alternate)
    case 'codeBlock': {
      const code = (node.content ?? []).map((child) => child.text ?? '').join('')
      const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((ticks) => ticks.length))
      const fence = '`'.repeat(longest + 1)
      return `${fence}${String(node.attrs?.language ?? '')}\n${code}\n${fence}`
    }
    case 'table':
      return serializeTable(node)
    default:
      return serializeParagraph(node)
  }
}

/** 空段落不写出去。 */
export function serializeNotes(blocks: JSONContent[]): string {
  const parts: string[] = []
  let previousType = ''
  let alternate = false
  for (const block of blocks) {
    // 两个挨着的列表用不同的符号，否则读回来会并成一个。
    alternate = block.type === previousType ? !alternate : false
    const source = serializeBlock(block, alternate)
    if (!source) continue
    parts.push(source)
    previousType = block.type ?? ''
  }
  return parts.join('\n\n')
}
