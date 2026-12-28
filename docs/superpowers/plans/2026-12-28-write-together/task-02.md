# Task 2: 导入 Markdown

> 第 2 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 2 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 三份「纯剧本」格式的稿子能认出格、镜、时长、景别，认不出的内容都留在说明文字里，一行不丢。

**怎么验证：** `pnpm test`，新增 12 条。

**Files:**

- Create: `packages/script/src/markdown/syntax.ts` — 「纯剧本」格式里各种行的写法，导入导出共用
- Create: `packages/script/src/markdown/inline.ts` — 认出一行之内的加粗、斜体、链接
- Create: `packages/script/src/markdown/notes.ts` — 认出说明文字里的段落、标题、列表、引用、表格
- Create: `packages/script/src/markdown/import.ts` — Markdown 变成剧本
- Modify: `packages/script/src/index.ts:6`
- Test: `packages/script/test/story.ts` — 读测试样本或本机的真实剧本
- Test: `packages/script/test/import.test.ts` — 导入和粘贴的识别规则
- Test: `packages/script/test/fixtures/1.md`、`2.md`、`3.md` — 三份六格剧本的样本，从计划旁边搬过来

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/script/src/ids.ts
function newId(): string

// packages/script/src/kinds.ts
const FIELD_KINDS: readonly ['visual', 'camera', 'sound', 'dialogue', 'note']
const KIND_LABELS: Record<FieldKind, string>
const SHOT_SIZES: readonly ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写']
type FieldKind = (typeof FIELD_KINDS)[number]
type ShotSize = (typeof SHOT_SIZES)[number]
const DEFAULT_KINDS: readonly FieldKind[]
function detectSize(visual: string, camera: string): ShotSize | null

// packages/script/src/seconds.ts
function parseSeconds(input: string): number | null
const DEFAULT_TARGET_SECONDS = 15
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// packages/script/src/markdown/import.ts
function importMarkdown(markdown: string): ImportedScript
function importInto(markdown: string, scriptDefault: number): JSONContent[]
interface ImportedScript {
  /** 没有一级标题时为 null，由调用方用文件名代替。 */
  title: string | null
  defaultTarget: number
  doc: JSONContent
}

// packages/script/src/markdown/syntax.ts
function matchFieldLine(line: string): { kind: FieldKind; text: string } | null
function matchShotMarker(line: string): ShotMarker | null
function matchHeading(line: string): { level: number; text: string } | null
const isRule: (line: string) => boolean
const hasLetterPrefix: (title: string) => boolean
interface ShotMarker {
  seconds: number | null
  /** undefined 表示标记里没写景别，要从文字里认；null 表示写明了「无」。 */
  size: ShotSize | null | undefined
  /** 和标记写在同一行的内容。 */
  rest: string
}

// packages/script/test/story.ts
function story(no: number): string
```

---

- [ ] **Step 1: 放好测试样本，写测试**

样本在这份计划旁边的 `samples` 文件夹里，搬进测试目录。它们的格、镜、时长、景别、标点和每段的长度都和真实剧本一样，其余的字换成了无关的字，因为真实剧本不能进仓库。

新建 `packages/script/test/story.ts`：

```ts
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 第几份六格剧本，从 1 数。真实剧本不能离开公司，所以仓库里放的是样本：
 * 格、镜、时长、景别、标点和每段的长度都是真的，其余的字换成了无关的字。
 * 设了 JUBEN_SCRIPTS，就改用那个文件夹里的真实剧本，按文件名排序。
 */
export function story(no: number): string {
  const folder = process.env.JUBEN_SCRIPTS
  if (!folder) return readFileSync(new URL(`./fixtures/${no}.md`, import.meta.url), 'utf8')
  const names = readdirSync(folder).filter((name) => name.endsWith('-纯剧本.md'))
  return readFileSync(join(folder, names.sort()[no - 1]!), 'utf8')
}
```

新建 `packages/script/test/import.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { buildOutline, importInto, importMarkdown, scriptSchema } from '../src/index.ts'
import { story } from './story.ts'

const outlineOf = (source: string) => {
  const { doc, defaultTarget } = importMarkdown(source)
  return buildOutline(scriptSchema.nodeFromJSON(doc), defaultTarget)
}

describe('三份六格剧本', () => {
  it.each([
    [1, 31, 19],
    [2, 33, 24],
    [3, 34, 22],
  ])('第 %i 份：6 格、%i 镜，自动认出 %i 镜的景别', (no, shots, sized) => {
    const outline = outlineOf(story(no))
    expect([outline.segmentCount, outline.shotCount]).toEqual([6, shots])
    expect(outline.segments.map((s) => s.totalTenths)).toEqual(Array(6).fill(150))
    expect(outline.segments.every((s) => s.status === 'ok')).toBe(true)
    expect(outline.segments.flatMap((s) => s.shots).filter((s) => s.size)).toHaveLength(sized)
  })
})

describe('识别', () => {
  it('标记的几种写法都认，数字只是写法，镜号重新算', () => {
    const outline = outlineOf(
      ['## A · 出门', '**7（3.5s）**', '甲', '2(4秒)', '乙', '**3（未定）** 丙', '**9（2s · 特写）**', '中景。'].join(
        '\n',
      ),
    )
    expect(outline.segments[0]!.shots.map((s) => [s.no, s.seconds, s.size, s.texts.visual])).toEqual([
      [1, 3.5, null, ['甲']],
      [2, 4, null, ['乙']],
      [3, null, null, ['丙']],
      [4, 2, '特写', ['中景。']],
    ])
  })

  it('二级标题下面有镜头，或以「字母 · 」开头才是格，其他标题是说明文字', () => {
    const { doc } = importMarkdown('## 守则\n不许变\n\n## B · 归家\n\n## 出门\n说明\n\n**1（2s）**\n甲')
    expect(doc.content!.map((node) => node.type)).toEqual([
      'heading',
      'paragraph',
      'segment',
      'segment',
      'paragraph',
      'shot',
    ])
  })

  it('句子里的「3（2s）后」不会被当成镜头', () => {
    expect(outlineOf('## A · 出门\n\n3（2s）后它停下来').shotCount).toBe(0)
  })

  it('缺少的画面、镜头、音效补成空段落，方便直接写', () => {
    const { doc } = importMarkdown('**1（2s）**\n音效：风声')
    expect(doc.content![0]!.content!.map((node) => node.attrs!.kind)).toEqual(['sound', 'visual', 'camera'])
  })

  it('没有一级标题时标题为空；规格行里的每格时长当默认值', () => {
    const imported = importMarkdown('每格 12s / 竖屏\n\n**1（2s）**\n甲')
    expect([imported.title, imported.defaultTarget]).toEqual([null, 12])
  })

  it('空白内容得到一个空段落', () => {
    expect(importMarkdown('').doc.content).toHaveLength(1)
  })

  it('代码块里的内容不当成标题和镜头', () => {
    const { doc } = importMarkdown('```\n## A · 假的\n**1（2s）**\n```\n\n正文')
    expect(doc.content!.map((node) => node.type)).toEqual(['codeBlock', 'paragraph'])
  })
})

describe('粘贴进已有的剧本', () => {
  const targets = (markdown: string, scriptDefault: number) =>
    importInto(markdown, scriptDefault)
      .filter((node) => node.type === 'segment')
      .map((node) => node.attrs!.targetSeconds)

  it('一级标题留成标题，不丢', () => {
    expect(importInto('# 出游\n\n正文', 15).map((node) => [node.type, node.content![0]!.text])).toEqual([
      ['heading', '出游'],
      ['paragraph', '正文'],
    ])
  })

  it('原文写明的每格时长记到格上；没写就跟着剧本的默认值', () => {
    const body = '## A · 出门\n\n**1（2s）**\n甲\n\n## B · 归家\n\n目标时长：15s\n\n**1（2s）**\n乙'
    expect(targets(body, 12)).toEqual([null, 15])
    expect(targets(`每格 12s\n\n${body}`, 12)).toEqual([null, 15])
    expect(targets(`每格 12s\n\n${body}`, 15)).toEqual([12, null])
  })
})
```

运行：

```bash
mv docs/superpowers/plans/2026-12-28-write-together/samples packages/script/test/fixtures
ls packages/script/test/fixtures
```

预期：列出 `1.md`、`2.md`、`3.md`。

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run packages/script/test/import.test.ts
```

预期：失败，提示 `importMarkdown is not a function`。

- [ ] **Step 3: 写各种行的写法**

导入和导出都从这里取写法，保证两边一致。没加粗的镜头标记必须独占一行，免得把「3（2s）后它停下来」这种句子当成镜头。

新建 `packages/script/src/markdown/syntax.ts`：

```ts
import { FIELD_KINDS, KIND_LABELS, SHOT_SIZES } from '../kinds.ts'
import type { FieldKind, ShotSize } from '../kinds.ts'
import { parseSeconds } from '../seconds.ts'

/** 「纯剧本」格式里各种行的写法，导入和导出都从这里取，保证两边一致。 */

const LABELS = Object.fromEntries(
  FIELD_KINDS.filter((kind) => kind !== 'visual').map((kind) => [KIND_LABELS[kind], kind]),
) as Record<string, FieldKind>
const LABEL = Object.keys(LABELS).join('|')
const FIELD_LINE = new RegExp(`^(${LABEL})[：:]\\s*(.*)$`)
const BOLD_LABEL_LINE = new RegExp(`^\\*\\*(${LABEL})(?:\\*\\*[：:]|[：:]\\*\\*)\\s*(.*)$`)
const BOLD_LINE = new RegExp(`^\\*\\*(${LABEL})[：:]\\s*(.*)$`)

/**
 * 「镜头：低角度」→ camera。不带前缀的返回 null，由调用方当作画面。
 * 也认「**镜头：**低角度」和整行加粗的「**镜头：低角度**」。
 */
export function matchFieldLine(line: string): { kind: FieldKind; text: string } | null {
  const match = FIELD_LINE.exec(line) ?? BOLD_LABEL_LINE.exec(line)
  if (match) return { kind: LABELS[match[1]!]!, text: match[2]! }
  const bold = BOLD_LINE.exec(line)
  return bold ? { kind: LABELS[bold[1]!]!, text: `**${bold[2]!}` } : null
}

const TIME = '未定|\\d+(?:\\.\\d+)?\\s*(?:s|S|秒)'
const SIZE = `(?:\\s*[·・,，]\\s*(${[...SHOT_SIZES, '无'].sort((a, b) => b.length - a.length).join('|')}))?`
const INNER = `(\\d+)\\s*[（(]\\s*(${TIME})${SIZE}\\s*[）)]`
const BOLD_MARKER = new RegExp(`^\\*\\*\\s*${INNER}\\s*\\*\\*\\s*(.*)$`)
const PLAIN_MARKER = new RegExp(`^${INNER}\\s*$`)

export interface ShotMarker {
  seconds: number | null
  /** undefined 表示标记里没写景别，要从文字里认；null 表示写明了「无」。 */
  size: ShotSize | null | undefined
  /** 和标记写在同一行的内容。 */
  rest: string
}

/** 「**2（3.5s · 特写）**」。没加粗的写法必须独占一行，免得误伤「3（2s）后」这类句子。 */
export function matchShotMarker(line: string): ShotMarker | null {
  const match = BOLD_MARKER.exec(line) ?? PLAIN_MARKER.exec(line)
  if (!match) return null
  const size = match[3]
  return {
    seconds: match[2] === '未定' ? null : parseSeconds(match[2]!),
    size: size === undefined ? undefined : size === '无' ? null : (size as ShotSize),
    rest: match[4] ?? '',
  }
}

export function matchHeading(line: string): { level: number; text: string } | null {
  const match = /^(#{1,6})(?:\s+(.*?))?\s*$/.exec(line)
  return match ? { level: match[1]!.length, text: match[2] ?? '' } : null
}

export const isRule = (line: string): boolean => /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)

/** 「A · 白天 · 晴」这种写法的标题一定是格。 */
export const hasLetterPrefix = (title: string): boolean => /^[A-Z]\s*[·・]/.test(title)

export function matchTargetLine(line: string, label: '目标时长' | '默认目标时长'): number | null {
  const match = new RegExp(`^${label}[：:]\\s*(.+)$`).exec(line.trim())
  return match ? parseSeconds(match[1]!) : null
}

/** 规格行里的「每格 15s」。 */
export function matchDefaultTarget(text: string): number | null {
  const match = /每格\s*(\d+(?:\.\d+)?)\s*(?:s|秒)/i.exec(text)
  return match ? parseSeconds(match[1]!) : null
}

/** 代码块的起止行，块里的内容不能当成标题或镜头标记。 */
export function matchFence(line: string): string | null {
  return /^(`{3,}|~{3,})/.exec(line)?.[1] ?? null
}
```

- [ ] **Step 4: 写行内文字的识别**

不用现成组件，因为它们会改动原文：丢掉图片地址、把 `<` 写成 `&lt;`、认不出「**“你好”**他说」里的加粗。认不出的写法一律当普通文字保留。

新建 `packages/script/src/markdown/inline.ts`：

```ts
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
```

- [ ] **Step 5: 写说明文字的识别**

`marked` 只用来分块，行内文字交给上一步写的 `inline.ts`。

新建 `packages/script/src/markdown/notes.ts`：

```ts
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
```

- [ ] **Step 6: 写导入**

`importMarkdown` 得到一份新剧本；`importInto` 给粘贴用，一级标题留成一行标题，不当剧本名。

新建 `packages/script/src/markdown/import.ts`：

```ts
import type { JSONContent } from '@tiptap/core'
import { newId } from '../ids.ts'
import { DEFAULT_KINDS, detectSize } from '../kinds.ts'
import type { FieldKind } from '../kinds.ts'
import { DEFAULT_TARGET_SECONDS } from '../seconds.ts'
import { parseInline, plainText } from './inline.ts'
import { parseNotes } from './notes.ts'
import {
  hasLetterPrefix,
  isRule,
  matchDefaultTarget,
  matchFence,
  matchFieldLine,
  matchHeading,
  matchShotMarker,
  matchTargetLine,
} from './syntax.ts'
import type { ShotMarker } from './syntax.ts'

export interface ImportedScript {
  /** 没有一级标题时为 null，由调用方用文件名代替。 */
  title: string | null
  defaultTarget: number
  doc: JSONContent
}

interface DraftField {
  kind: FieldKind
  source: string
}

function shotNode(marker: ShotMarker, fields: DraftField[]): JSONContent {
  const plainOf = (kind: FieldKind) => plainText(fields.find((field) => field.kind === kind)?.source ?? '')
  const size = marker.size === undefined ? detectSize(plainOf('visual'), plainOf('camera')) : marker.size
  // 补齐默认的几段，分镜表里每一镜都有画面、镜头、音效可以直接写。
  const missing = DEFAULT_KINDS.filter((kind) => !fields.some((field) => field.kind === kind))
  const all = [...fields, ...missing.map((kind): DraftField => ({ kind, source: '' }))]
  return {
    type: 'shot',
    attrs: { id: newId(), seconds: marker.seconds, size },
    content: all.map(({ kind, source }) => ({
      type: 'field',
      attrs: { kind },
      content: parseInline(source, 'field'),
    })),
  }
}

/** 从标题往下看，在下一个一、二级标题之前有没有镜头标记。 */
function hasShotsBelow(lines: string[], from: number): boolean {
  let fence: string | null = null
  for (const line of lines.slice(from)) {
    const mark = matchFence(line)
    if (fence) {
      if (mark?.startsWith(fence)) fence = null
      continue
    }
    if (mark) {
      fence = mark
      continue
    }
    const heading = matchHeading(line)
    if (heading && heading.level <= 2) return false
    if (matchShotMarker(line)) return true
  }
  return false
}

function nextFilledLine(lines: string[], from: number): number {
  let index = from
  while (index < lines.length && !lines[index]!.trim()) index += 1
  return index
}

/** 第 index 行是一格的标题时，返回标题、目标时长和正文从哪一行开始。 */
function segmentAt(lines: string[], index: number) {
  const heading = matchHeading(lines[index] ?? '')
  if (heading?.level !== 2) return null
  const title = plainText(heading.text)
  const next = nextFilledLine(lines, index + 1)
  const target = matchTargetLine(lines[next] ?? '', '目标时长')
  const isSegment = target !== null || hasLetterPrefix(title) || hasShotsBelow(lines, index + 1)
  return isSegment ? { title, target, lastLine: target === null ? index : next } : null
}

interface Parsed {
  title: string | null
  /** 原文写明的默认目标时长。 */
  statedDefault: number | null
  content: JSONContent[]
}

/** 把「纯剧本」格式的 Markdown 变成一份新剧本。认不出的内容都留在说明文字里，不丢任何一行。 */
export function importMarkdown(markdown: string): ImportedScript {
  const { title, statedDefault, content } = parse(markdown)
  const defaultTarget = statedDefault ?? DEFAULT_TARGET_SECONDS
  setTargets(content, defaultTarget, null)
  return { title, defaultTarget, doc: { type: 'doc', content: withBlockIds(content) } }
}

/** 粘贴进已有的剧本时用：一级标题留成一行标题，原文写明的默认目标时长记到每一格上。 */
export function importInto(markdown: string, scriptDefault: number): JSONContent[] {
  const { title, statedDefault, content } = parse(markdown)
  setTargets(content, scriptDefault, statedDefault)
  const heading = title ? [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] }] : []
  return withBlockIds([...heading, ...content])
}

/** 和剧本默认值一样的不单独记，以后改默认值时它会跟着变。 */
function setTargets(content: JSONContent[], scriptDefault: number, statedDefault: number | null): void {
  for (const { type, attrs } of content) {
    if (type !== 'segment') continue
    const target = (attrs!.targetSeconds as number | null) ?? statedDefault
    attrs!.targetSeconds = target === scriptDefault ? null : target
  }
}

function parse(markdown: string): Parsed {
  const source = markdown
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const lines = source.map((line) => line.trimEnd())
  const content: JSONContent[] = []
  let title: string | null = null
  let explicitDefault: number | null = null
  let prelude = ''
  let started = false

  let notes: string[] = []
  let shot: { marker: ShotMarker; fields: DraftField[] } | null = null
  let fence: string | null = null

  const flushNotes = () => {
    const text = notes.join('\n')
    if (!started) prelude += `${text}\n`
    if (text.trim()) content.push(...parseNotes(text))
    notes = []
  }
  const flushShot = () => {
    if (shot) content.push(shotNode(shot.marker, shot.fields))
    shot = null
  }
  const addFieldLine = (line: string) => {
    const field = matchFieldLine(line)
    shot!.fields.push(field ? { kind: field.kind, source: field.text } : { kind: 'visual', source: line })
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    if (!shot) {
      const mark = matchFence(line)
      if (mark && (!fence || mark.startsWith(fence))) {
        fence = fence ? null : mark
        notes.push(line)
        continue
      }
      if (fence) {
        notes.push(source[i]!)
        continue
      }
    }

    const heading = matchHeading(line)
    if (heading) {
      flushShot()
      const segment = segmentAt(lines, i)
      if (segment) {
        flushNotes()
        started = true
        content.push({
          type: 'segment',
          attrs: { id: newId(), targetSeconds: segment.target },
          content: segment.title ? [{ type: 'text', text: segment.title }] : [],
        })
        i = segment.lastLine
      } else if (heading.level === 1 && title === null && !started) {
        title = plainText(heading.text)
        const next = nextFilledLine(lines, i + 1)
        explicitDefault = matchTargetLine(lines[next] ?? '', '默认目标时长')
        if (explicitDefault !== null) i = next
      } else {
        notes.push(line)
      }
      continue
    }

    const marker = matchShotMarker(line)
    if (marker) {
      flushShot()
      flushNotes()
      started = true
      shot = { marker, fields: [] }
      if (marker.rest) addFieldLine(marker.rest)
      continue
    }

    if (isRule(line)) {
      // 格之间的分隔线和镜后面的收尾线只是排版，导出时会补回来。
      const isLayout = shot !== null || segmentAt(lines, nextFilledLine(lines, i + 1)) !== null
      flushShot()
      if (!isLayout) {
        flushNotes()
        content.push({ type: 'horizontalRule' })
      }
      continue
    }

    if (!shot) notes.push(line)
    else if (line.trim()) addFieldLine(line.trim())
  }
  flushShot()
  flushNotes()

  return { title, statedDefault: explicitDefault ?? matchDefaultTarget(prelude), content }
}

function withBlockIds(content: JSONContent[]): JSONContent[] {
  const nodes = content.map((node): JSONContent => {
    const next = { ...node }
    if (node.type === 'paragraph' || node.type === 'heading') next.attrs = { ...node.attrs, id: newId() }
    if (node.content && node.type !== 'shot' && node.type !== 'segment') next.content = withBlockIds(node.content)
    return next
  })
  return nodes.length > 0 ? nodes : [{ type: 'paragraph', attrs: { id: newId() } }]
}
```

修改 `packages/script/src/index.ts`：

```diff
--- a/packages/script/src/index.ts
+++ b/packages/script/src/index.ts
@@ -4,3 +4,6 @@
 export * from './nodes.ts'
 export * from './outline.ts'
 export * from './seconds.ts'
+export { importInto, importMarkdown } from './markdown/import.ts'
+export type { ImportedScript } from './markdown/import.ts'
+export { matchFieldLine, matchShotMarker } from './markdown/syntax.ts'
```

- [ ] **Step 7: 运行，确认通过**

运行：

```bash
pnpm vitest run packages/script/test/import.test.ts
```

预期：通过，显示 `Tests 12 passed (12)`。

- [ ] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(script): 导入纯剧本格式的 Markdown"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
