import type { JSONContent } from '@tiptap/core'
import { Lexer, Tokenizer } from 'marked'
import type { Token, Tokens } from 'marked'
import { parseInline } from './inline.ts'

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

function parseTable(table: Tokens.Table): JSONContent {
  const row = (type: 'tableHeader' | 'tableCell', cells: Tokens.TableCell[]): JSONContent => ({
    type: 'tableRow',
    content: cells.map((cell, index) => ({
      type,
      attrs: { align: table.align[index] ?? null },
      content: [richParagraph(cell.text.replace(/<br\s*\/?>/gi, '\n'))],
    })),
  })
  return {
    type: 'table',
    content: [row('tableHeader', table.header), ...table.rows.map((cells) => row('tableCell', cells))],
  }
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

/** 不单独识别「[1]: 地址」这种定义：marked 会把重复的定义直接丢掉。当普通段落就不会丢。 */
class KeepDefinitions extends Tokenizer {
  override def(): undefined {
    return undefined
  }
}

export function parseNotes(markdown: string): JSONContent[] {
  return parseBlocks(new Lexer({ gfm: true, tokenizer: new KeepDefinitions() }).blockTokens(markdown, []))
}
