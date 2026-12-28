# Task 3: 导出 Markdown，往返不变

> 第 3 个任务，一共 19 个。开始前先读 [主计划](../2026-12-28-write-together.md) 里的 Global Constraints，每个任务都要遵守。
> 所有命令都在仓库根目录运行。代码可以照抄，也可以用 `node docs/superpowers/plans/2026-12-28-write-together/take.mjs 3 <步骤>` 直接写进项目，两种结果一样。

**做完能看到：** 导出再导入，格、镜、时长、景别和文字都不变；三份样本导出后和原稿逐字一致。

**怎么验证：** `pnpm test`，新增 21 条，其中一条随机生成 3000 份剧本查往返。

**Files:**

- Create: `packages/script/src/markdown/export.ts` — 剧本变成 Markdown
- Modify: `packages/script/src/markdown/inline.ts:176`
- Modify: `packages/script/src/markdown/notes.ts:3,110`
- Modify: `packages/script/src/index.ts:8`
- Test: `packages/script/test/random.ts` — 随机生成剧本，用来查往返
- Test: `packages/script/test/export.test.ts` — 导出，以及导出再导入不变

**Interfaces:**

- Consumes（前面的任务已经做好的）:

```ts
// packages/script/src/kinds.ts
function detectSize(visual: string, camera: string): ShotSize | null
const KIND_LABELS: Record<FieldKind, string>
function toKind(value: unknown): FieldKind
function toSize(value: unknown): ShotSize | null
type FieldKind = (typeof FIELD_KINDS)[number]
type ShotSize = (typeof SHOT_SIZES)[number]

// packages/script/src/markdown/import.ts
function importMarkdown(markdown: string): ImportedScript
interface ImportedScript {
  /** 没有一级标题时为 null，由调用方用文件名代替。 */
  title: string | null
  defaultTarget: number
  doc: JSONContent
}

// packages/script/src/markdown/syntax.ts
const isRule: (line: string) => boolean
function matchShotMarker(line: string): ShotMarker | null
const hasLetterPrefix: (title: string) => boolean
function matchFieldLine(line: string): { kind: FieldKind; text: string } | null
function matchHeading(line: string): { level: number; text: string } | null
interface ShotMarker {
  seconds: number | null
  /** undefined 表示标记里没写景别，要从文字里认；null 表示写明了「无」。 */
  size: ShotSize | null | undefined
  /** 和标记写在同一行的内容。 */
  rest: string
}

// packages/script/src/seconds.ts
function formatSeconds(seconds: number): string

// packages/script/test/build.ts
const docJSON: (...content: JSONContent[]) => JSONContent
const field: (kind: string, value: string | JSONContent[]) => JSONContent
const h: (level: number, value: string, id: string | null = null) => JSONContent
const p: (value: string | JSONContent[], id: string | null = null) => JSONContent
const segment: (title: string, id: string | null = null, targetSeconds: number | null = null) => JSONContent
const shot: (
  attrs: { id?: string | null; seconds?: number | null; size?: string | null },
  ...content: JSONContent[]
) => JSONContent
const text: (value: string, ...marks: string[]) => JSONContent

// packages/script/test/story.ts
function story(no: number): string
```

- Produces（后面的任务要用的，名字和类型不能变）:

```ts
// packages/script/src/markdown/export.ts
function exportMarkdown({ title, defaultTarget, doc }: ExportInput): string
function exportSegment(doc: JSONContent, segmentId: string, defaultTarget: number): string
interface ExportInput {
  title: string
  defaultTarget: number
  doc: JSONContent
}
```

---

- [ ] **Step 1: 写测试**

`random.ts` 随机拼出各种少见的内容：文字碰巧像镜头标记、空镜、嵌套列表、首尾带空格的加粗。

新建 `packages/script/test/random.ts`：

```ts
import type { JSONContent } from '@tiptap/core'
import { FIELD_KINDS, SHOT_SIZES } from '../src/index.ts'
import { docJSON, field, h, p, segment, shot, text } from './build.ts'

/** 固定种子的随机数，出错时能用同一个种子重现。 */
function random(seed: number) {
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
  const item = (): JSONContent => ({ type: 'listItem', content: [note(), ...(next() < 0.2 ? [note()] : [])] })
  const cell = (type: string): JSONContent => ({ type, content: [note()] })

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
```

新建 `packages/script/test/export.test.ts`：

```ts
import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { exportMarkdown, exportSegment, importMarkdown } from '../src/index.ts'
import { docJSON, field, h, p, segment, shot, text } from './build.ts'
import { normalize, randomScript } from './random.ts'
import { story } from './story.ts'

const roundTrip = (doc: JSONContent, title = '剧本', defaultTarget = 15) =>
  importMarkdown(exportMarkdown({ title, defaultTarget, doc }))

describe('导出', () => {
  it('景别和认出来的不一样才写进标记，清空了写「无」', () => {
    const markdown = exportMarkdown({
      title: '剧本',
      defaultTarget: 15,
      doc: docJSON(
        shot({ seconds: 3, size: '中景' }, field('visual', '中景。')),
        shot({ seconds: 3, size: '特写' }, field('visual', '中景。')),
        shot({ size: null }, field('visual', '中景。')),
      ),
    })
    expect(markdown.match(/^\*\*.*$/gm)).toEqual(['**1（3.0s）**', '**2（3.0s · 特写）**', '**3（未定 · 无）**'])
  })

  it('目标时长只在需要时写', () => {
    const doc = docJSON(segment('A · 出门'), segment('B · 归家', null, 12), segment('片尾'))
    const markdown = exportMarkdown({ title: '剧本', defaultTarget: 15, doc })
    expect(markdown.match(/^目标时长.*$/gm)).toEqual(['目标时长：12s', '目标时长：15s'])
    expect(importMarkdown(markdown).doc.content!.map((node) => node.attrs!.targetSeconds)).toEqual([null, 12, null])
  })

  it('默认目标时长和说明文字里写的不同时，写在剧本名下面', () => {
    const doc = docJSON(p('每格 15s / 竖屏'), segment('A · 出门'))
    expect(exportMarkdown({ title: '剧本', defaultTarget: 15, doc })).not.toContain('默认目标时长')
    const markdown = exportMarkdown({ title: '剧本', defaultTarget: 12, doc })
    expect(markdown.split('\n').slice(0, 3)).toEqual(['# 剧本', '', '默认目标时长：12s'])
    expect(importMarkdown(markdown).defaultTarget).toBe(12)
  })

  it('镜后面的说明文字不会并进画面', () => {
    const doc = docJSON(
      shot({ seconds: 3 }, field('visual', '甲')),
      p('夹在中间'),
      shot({ seconds: 3 }, field('visual', '乙')),
    )
    expect(roundTrip(doc).doc.content!.map((node) => node.type)).toEqual(['shot', 'paragraph', 'shot'])
  })

  it('只导出一格', () => {
    const doc = docJSON(segment('A · 出门', 'a'), shot({ seconds: 3 }, field('visual', '甲')), segment('B · 归家', 'b'))
    expect(exportSegment(doc, 'a', 15)).toBe('## A · 出门\n\n**1（3.0s）**\n甲\n')
    expect(exportSegment(doc, '没有这个编号', 15)).toBe('')
  })
})

describe('往返', () => {
  it.each([1, 2, 3])('第 %i 份六格剧本：导出和原稿逐字一致（连续空行算一行）', (no) => {
    const source = story(no)
    const { title, defaultTarget, doc } = importMarkdown(source)
    const exported = exportMarkdown({ title: title!, defaultTarget, doc })
    const squeeze = (value: string) => value.replace(/\n{3,}/g, '\n\n').trim()
    expect(squeeze(exported)).toBe(squeeze(source))
  })

  it.each<[string, JSONContent]>([
    ['画面以「镜头：」开头', shot({}, field('visual', '镜头：这是画面'))],
    ['画面像镜头标记', shot({}, field('visual', '1（2s）'))],
    ['画面像标题和分隔线', shot({}, field('visual', '# 甲'), field('visual', '---'))],
    ['画面里有星号和反斜杠', shot({}, field('visual', '3*4*5 和 a\\*b 和 **'))],
    ['加粗斜体嵌套', shot({}, field('visual', [text('甲'), text('乙', 'bold'), text('丙', 'bold', 'italic')]))],
    ['说明像列表', p('1. 不是列表')],
    ['说明像标题', p('# 不是标题')],
    ['说明像镜头标记', p('3（2s）')],
    ['说明像目标时长', p('目标时长：12s')],
    ['说明里有网页标签', p('a < b，<div>块</div>，{name}')],
    ['说明里有图片', p('![图](https://example.com/a.png)')],
    ['会被误认成格的标题', h(3, '小结')],
  ])('%s', (_name, block) => {
    const doc = docJSON(segment('A · 出门'), block, shot({ seconds: 2 }, field('visual', '乙')))
    expect(normalize(roundTrip(doc).doc)).toEqual(normalize(doc))
  })

  it('随机生成 3000 份剧本，导出再导入都不变', () => {
    for (let seed = 1; seed <= 3000; seed += 1) {
      const { title, defaultTarget, doc } = randomScript(seed)
      const back = roundTrip(doc, title, defaultTarget)
      expect([seed, back.title, back.defaultTarget, normalize(back.doc, defaultTarget)]).toEqual([
        seed,
        title,
        defaultTarget,
        normalize(doc, defaultTarget),
      ])
    }
  })
})
```

- [ ] **Step 2: 运行，确认失败**

运行：

```bash
pnpm vitest run packages/script/test/export.test.ts
```

预期：失败，提示 `exportMarkdown is not a function`。

- [ ] **Step 3: 补上行内文字的写法**

每种写法都先读回来核对，一样才用；都不行就依次放弃斜体、全部格式。文字永远保住。

修改 `packages/script/src/markdown/inline.ts`：

```diff
--- a/packages/script/src/markdown/inline.ts
+++ b/packages/script/src/markdown/inline.ts
@@ -174,3 +174,99 @@
     .map((node) => node.text ?? '')
     .join('')
 }
+
+/** 地址里的空格和括号会打断 [文字](地址)，换成百分号写法，打开的还是同一个地址。 */
+function encodeHref(href: string): string {
+  return href.replace(/[\s()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
+}
+
+function toRuns(content: JSONContent[] | undefined): Run[] {
+  return (content ?? []).map((node) => {
+    if (node.type === 'hardBreak') return { text: '\n' }
+    const run: Run = { text: node.text ?? '' }
+    for (const mark of node.marks ?? []) {
+      if (mark.type === 'bold') run.bold = true
+      if (mark.type === 'italic') run.italic = true
+      if (mark.type === 'strike') run.strike = true
+      if (mark.type === 'code') run.code = true
+      if (mark.type === 'link' && mark.attrs?.href) run.href = encodeHref(String(mark.attrs.href))
+    }
+    return run
+  })
+}
+
+const LAYERS = ['href', 'bold', 'italic', 'strike', 'code'] as const
+const MARKERS = { bold: '**', italic: '*', strike: '~~' }
+
+function render(runs: Run[], escape: boolean, layer = 0): string {
+  const key = LAYERS[layer]
+  if (!key) {
+    const text = runs.map((run) => run.text).join('')
+    return escape ? text.replace(/[\\*`[\]~]/g, '\\$&') : text
+  }
+  let out = ''
+  for (let i = 0; i < runs.length;) {
+    let end = i + 1
+    while (end < runs.length && runs[end]![key] === runs[i]![key]) end += 1
+    const group = runs.slice(i, end)
+    const value = group[0]![key]
+    i = end
+    if (value === undefined) {
+      out += render(group, escape, layer + 1)
+    } else if (key === 'code') {
+      const text = group.map((run) => run.text).join('')
+      const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length))
+      const ticks = '`'.repeat(longest + 1)
+      const pad = /^`|`$|^ .* $/s.test(text) ? ' ' : ''
+      out += ticks + pad + text + pad + ticks
+    } else {
+      // 「** 粗 **」这种首尾带空格的写法不成立，把空格挪到标记外面。
+      const [, lead, body, tail] = /^(\s*)(.*?)(\s*)$/s.exec(render(group, escape, layer + 1))!
+      const wrapped = key === 'href' ? `[${body}](${String(value)})` : MARKERS[key] + body + MARKERS[key]
+      out += body ? lead + wrapped + tail : lead
+    }
+  }
+  return out
+}
+
+/** 逐字列出文字和格式，用来比较两段内容是否一样。空格上的格式和每行首尾的空格看不出来，不比较。 */
+function fingerprint(content: JSONContent[]): string {
+  const chars = toRuns(content).flatMap(({ text, href, bold, italic, strike, code }) =>
+    [...text].map((ch) =>
+      /\s/.test(ch) ? ch : JSON.stringify([ch, href, bold, code ? 0 : italic, code ? 0 : strike, code]),
+    ),
+  )
+  return chars
+    .join('\uE000')
+    .replace(/(?:\uE000?\s)*\n(?:\uE000?\s)*/g, '\n')
+    .replace(/^[\s\uE000]+|[\s\uE000]+$/g, '')
+}
+
+export const sameInline = (a: JSONContent[], b: JSONContent[]): boolean => fingerprint(a) === fingerprint(b)
+
+/**
+ * 按优先顺序给出几种写法：不加转义的在前，加反斜杠的在后；
+ * 都不行就依次放弃斜体、全部格式。最后一种只有文字，一定读得回来。
+ */
+export function* inlineCandidates(
+  content: JSONContent[] | undefined,
+): Generator<{ source: string; target: JSONContent[] }> {
+  const runs = toRuns(content).filter((run) => run.text)
+  const boldOnly = runs.map((run): Run => (run.bold ? { text: run.text, bold: true } : { text: run.text }))
+  const plain = runs.map(({ text }) => ({ text }))
+  for (const candidate of [runs, boldOnly, plain]) {
+    const target = toNodes(candidate)
+    yield { source: render(candidate, false), target }
+    yield { source: render(candidate, true), target }
+  }
+}
+
+/** 写成 Markdown，读回来和原来一样的写法才会被采用。文字永远保住。 */
+export function serializeInline(content: JSONContent[] | undefined, mode: InlineMode): string {
+  let last = ''
+  for (const { source, target } of inlineCandidates(content)) {
+    if (sameInline(parseInline(source, mode), target)) return source
+    last = source
+  }
+  return last
+}
```

- [ ] **Step 4: 补上说明文字的写法**

修改 `packages/script/src/markdown/notes.ts`：

```diff
--- a/packages/script/src/markdown/notes.ts
+++ b/packages/script/src/markdown/notes.ts
@@ -1,7 +1,8 @@
 import type { JSONContent } from '@tiptap/core'
 import { Lexer, Tokenizer } from 'marked'
 import type { Token, Tokens } from 'marked'
-import { parseInline } from './inline.ts'
+import { inlineCandidates, parseInline, sameInline, serializeInline } from './inline.ts'
+import { isRule, matchShotMarker } from './syntax.ts'
 
 /** 说明文字和 Markdown 互转。marked 只用来分块，行内文字由 inline.ts 处理。 */
 
@@ -108,3 +109,130 @@
 export function parseNotes(markdown: string): JSONContent[] {
   return parseBlocks(new Lexer({ gfm: true, tokenizer: new KeepDefinitions() }).blockTokens(markdown, []))
 }
+
+/** 行首的符号会让这一行变成标题、列表、引用等，前面加反斜杠。 */
+function escapeLineStart(line: string): string {
+  const numbered = line.replace(/^(\d+)([.)])/, '$1\\$2')
+  return numbered === line ? line.replace(/^[#>+\-=|~`*_<[]/, '\\$&') : numbered
+}
+
+/** 说明文字里碰巧和镜头标记、目标时长行一样的内容，加反斜杠避免被认成它们。 */
+const escapeMarker = (line: string): string =>
+  matchShotMarker(line) ? line.replace(/[（(]/, '\\$&') : line.replace(/^((?:默认)?目标时长)([：:])/, '$1\\$2')
+
+/** 一段文字不能被读成标题、列表、引用或别的块，否则就换下一种写法。 */
+function serializeParagraph(node: JSONContent): string {
+  let last = ''
+  for (const { source, target } of inlineCandidates(node.content)) {
+    const lines = source
+      .split('\n')
+      .map((line) => escapeMarker(line.trim()))
+      .filter(Boolean)
+    for (const candidate of [lines, lines.map(escapeLineStart)]) {
+      last = candidate.join('\n')
+      const back = parseNotes(last)
+      if (back.length === 0 && target.length === 0) return ''
+      if (back.length === 1 && back[0]!.type === 'paragraph' && sameInline(back[0]!.content ?? [], target)) return last
+    }
+  }
+  return last
+}
+
+function serializeHeading(node: JSONContent): string {
+  const marks = '#'.repeat(Number(node.attrs?.level) || 1)
+  const title = serializeInline(node.content, 'note')
+    .replace(/\s*\n\s*/g, ' ')
+    .trim()
+  return `${marks} ${title.replace(/(#+)$/, '\\$1')}`.trim()
+}
+
+const indent = (source: string, width: number): string => source.replace(/\n(?=[^\n])/g, `\n${' '.repeat(width)}`)
+
+const hasText = (node: JSONContent): boolean => Boolean(node.text?.trim()) || (node.content ?? []).some(hasText)
+
+function serializeList(node: JSONContent, alternate: boolean): string {
+  const from = Number(node.attrs?.start) || 1
+  return (node.content ?? [])
+    .map((item, index) => {
+      const marker = node.type === 'orderedList' ? `${from + index}${alternate ? ')' : '.'}` : alternate ? '+' : '-'
+      // 「- 」后面直接空行会让这一项断开，所以跳过开头的空段落。
+      const blocks = item.content ?? []
+      const start = blocks.findIndex((block) => block.type !== 'paragraph' || hasText(block))
+      const [first, ...rest] = start === -1 ? [] : blocks.slice(start)
+      const text = first ? serializeBlock(first, false) : ''
+      const head = isRule(`${marker} ${text}`) ? `\\${text}` : text
+      const body = serializeNotes(rest)
+      const nested = rest[0]?.type === 'bulletList' || rest[0]?.type === 'orderedList'
+      const source = body ? `${head}${nested ? '\n' : '\n\n'}${body}` : head
+      return `${marker} ${indent(source, marker.length + 1)}`.trimEnd()
+    })
+    .join('\n')
+}
+
+function serializeTable(node: JSONContent): string {
+  const rows = (node.content ?? []).map((row) =>
+    (row.content ?? []).map((cell) => ({
+      align: cell.attrs?.align as string | null | undefined,
+      source: (cell.content ?? [])
+        .map((block) =>
+          block.type === 'paragraph' ? serializeInline(block.content, 'note') : serializeBlock(block, false),
+        )
+        .filter(Boolean)
+        .join('\n')
+        .replace(/\s*\n\s*/g, '<br>')
+        .replace(/\|/g, '\\|'),
+    })),
+  )
+  const width = Math.max(0, ...rows.map((row) => row.length))
+  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
+  const cellsOf = (row: (typeof rows)[number]) => Array.from({ length: width }, (_, index) => row[index]?.source ?? '')
+  const rule = Array.from({ length: width }, (_, index) => {
+    const align = rows[0]?.[index]?.align
+    return align === 'center' ? ':-:' : align === 'right' ? '--:' : align === 'left' ? ':--' : '---'
+  })
+  const [header = [], ...body] = rows
+  return [line(cellsOf(header)), line(rule), ...body.map((row) => line(cellsOf(row)))].join('\n')
+}
+
+function serializeBlock(node: JSONContent, alternate: boolean): string {
+  switch (node.type) {
+    case 'heading':
+      return serializeHeading(node)
+    case 'horizontalRule':
+      return '---'
+    case 'blockquote':
+      return serializeNotes(node.content ?? [])
+        .split('\n')
+        .map((line) => (line ? `> ${line}` : '>'))
+        .join('\n')
+    case 'bulletList':
+    case 'orderedList':
+      return serializeList(node, alternate)
+    case 'codeBlock': {
+      const code = (node.content ?? []).map((child) => child.text ?? '').join('')
+      const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((ticks) => ticks.length))
+      const fence = '`'.repeat(longest + 1)
+      return `${fence}${String(node.attrs?.language ?? '')}\n${code}\n${fence}`
+    }
+    case 'table':
+      return serializeTable(node)
+    default:
+      return serializeParagraph(node)
+  }
+}
+
+/** 空段落不写出去。 */
+export function serializeNotes(blocks: JSONContent[]): string {
+  const parts: string[] = []
+  let previousType = ''
+  let alternate = false
+  for (const block of blocks) {
+    // 两个挨着的列表用不同的符号，否则读回来会并成一个。
+    alternate = block.type === previousType ? !alternate : false
+    const source = serializeBlock(block, alternate)
+    if (!source) continue
+    parts.push(source)
+    previousType = block.type ?? ''
+  }
+  return parts.join('\n\n')
+}
```

- [ ] **Step 5: 写导出**

只在需要时才写额外的标记，不给原来的剧本多加东西，对应设计文档 7.2 的表。

新建 `packages/script/src/markdown/export.ts`：

```ts
import type { JSONContent } from '@tiptap/core'
import { detectSize, KIND_LABELS, toKind, toSize } from '../kinds.ts'
import { formatSeconds } from '../seconds.ts'
import { importMarkdown } from './import.ts'
import { serializeInline } from './inline.ts'
import { serializeNotes } from './notes.ts'
import { hasLetterPrefix, isRule, matchFieldLine, matchHeading, matchShotMarker } from './syntax.ts'

export interface ExportInput {
  title: string
  defaultTarget: number
  doc: JSONContent
}

const textOf = (node: JSONContent): string => node.text ?? (node.content ?? []).map(textOf).join('')

const titleOf = (value: string): string =>
  serializeInline([{ type: 'text', text: value.replace(/\s+/g, ' ').trim() }], 'field')

/** 画面文字碰巧和「镜头：」、镜头标记、标题、分隔线写法一样时，加反斜杠。 */
function guardVisualLine(line: string): string {
  if (matchFieldLine(line)) return line.replace(/[：:]/, '\\$&')
  if (matchShotMarker(line)) return line.replace(/[（(]/, '\\$&')
  if (matchHeading(line) || isRule(line)) return `\\${line}`
  return line
}

function serializeShot(node: JSONContent, no: number): string {
  const fields = (node.content ?? [])
    .filter((child) => child.type === 'field' && textOf(child).trim())
    .map((child) => ({ kind: toKind(child.attrs?.kind), content: child.content }))
  const plainOf = (kind: string) => textOf({ content: fields.find((field) => field.kind === kind)?.content }).trim()

  const seconds = Number(node.attrs?.seconds) || null
  const size = toSize(node.attrs?.size)
  const time = seconds === null ? '未定' : `${seconds.toFixed(1)}s`
  const extra = size === detectSize(plainOf('visual'), plainOf('camera')) ? '' : ` · ${size ?? '无'}`
  const lines = fields.map(({ kind, content }) => {
    const source = serializeInline(content, 'field')
      .replace(/\s*\n\s*/g, ' ')
      .trim()
    return kind === 'visual' ? guardVisualLine(source) : `${KIND_LABELS[kind]}：${source}`
  })
  return [`**${no}（${time}${extra}）**`, ...lines].join('\n')
}

/**
 * 从下往上看每个标题会不会被认成格：
 * 普通二级标题会被误认的，写成三级；真正的格认不出来的，补一行目标时长。
 */
function headingPlan(blocks: JSONContent[]): { demoted: Set<number>; needsTarget: Set<number> } {
  const demoted = new Set<number>()
  const needsTarget = new Set<number>()
  let shotsBelow = false
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!
    const title = textOf(block).trim()
    if (block.type === 'shot') shotsBelow = true
    else if (block.type === 'segment') {
      if (!shotsBelow && !hasLetterPrefix(title)) needsTarget.add(i)
      shotsBelow = false
    } else if (block.type === 'heading' && block.attrs?.level === 2) {
      if (shotsBelow || hasLetterPrefix(title)) demoted.add(i)
      else shotsBelow = false
    } else if (block.type === 'heading' && block.attrs?.level === 1) shotsBelow = false
  }
  return { demoted, needsTarget }
}

function serializeBlocks(blocks: JSONContent[], defaultTarget: number): string[] {
  const { demoted, needsTarget } = headingPlan(blocks)
  const parts: string[] = []
  let notes: JSONContent[] = []
  let shotNo = 0
  let afterShot = false

  const flushNotes = () => {
    const source = serializeNotes(notes)
    // 说明文字紧跟在镜后面时，先用一条线收尾，否则会被并进这一镜的画面。
    if (source && afterShot && notes[0]!.type !== 'heading') parts.push('---')
    if (source) {
      parts.push(source)
      afterShot = false
    }
    notes = []
  }

  blocks.forEach((block, index) => {
    if (block.type === 'segment') {
      flushNotes()
      const target = Number(block.attrs?.targetSeconds) || defaultTarget
      parts.push('---', `## ${titleOf(textOf(block))}`.trim())
      if (target !== defaultTarget || needsTarget.has(index)) parts.push(`目标时长：${formatSeconds(target)}s`)
      shotNo = 0
      afterShot = false
    } else if (block.type === 'shot') {
      flushNotes()
      shotNo += 1
      parts.push(serializeShot(block, shotNo))
      afterShot = true
    } else if (demoted.has(index)) {
      notes.push({ ...block, attrs: { ...block.attrs, level: 3 } })
    } else {
      notes.push(block)
    }
  })
  flushNotes()
  return parts
}

/** 导出成「纯剧本」格式。导出的内容再导入，格、镜、时长、景别和文字都不变。 */
export function exportMarkdown({ title, defaultTarget, doc }: ExportInput): string {
  const heading = `# ${titleOf(title) || '未命名剧本'}`
  const body = serializeBlocks(doc.content ?? [], defaultTarget)
  const markdown = `${[heading, ...body].join('\n\n')}\n`
  if (importMarkdown(markdown).defaultTarget === defaultTarget) return markdown
  return `${[heading, `默认目标时长：${formatSeconds(defaultTarget)}s`, ...body].join('\n\n')}\n`
}

/** 只导出一格，从格标题开始。 */
export function exportSegment(doc: JSONContent, segmentId: string, defaultTarget: number): string {
  const blocks = doc.content ?? []
  const start = blocks.findIndex((block) => block.type === 'segment' && block.attrs?.id === segmentId)
  if (start === -1) return ''
  const next = blocks.findIndex((block, index) => index > start && block.type === 'segment')
  const parts = serializeBlocks(blocks.slice(start, next === -1 ? undefined : next), defaultTarget)
  return `${parts.slice(1).join('\n\n')}\n`
}
```

修改 `packages/script/src/index.ts`：

```diff
--- a/packages/script/src/index.ts
+++ b/packages/script/src/index.ts
@@ -6,4 +6,6 @@
 export * from './seconds.ts'
 export { importInto, importMarkdown } from './markdown/import.ts'
 export type { ImportedScript } from './markdown/import.ts'
+export { exportMarkdown, exportSegment } from './markdown/export.ts'
+export type { ExportInput } from './markdown/export.ts'
 export { matchFieldLine, matchShotMarker } from './markdown/syntax.ts'
```

- [ ] **Step 6: 运行，确认通过**

运行：

```bash
pnpm vitest run packages/script/test/export.test.ts
```

预期：通过，显示 `Tests 21 passed (21)`。

- [ ] **Step 7: 用本机的真实剧本再核对一遍**

只在这台 Mac 上做，真实剧本不会被复制，也不会进仓库。命令会自己找到放着三份「…-纯剧本.md」的文件夹。真实剧本如果改过，镜数和景别数会对不上，那是正常的，其他几条必须通过。

运行：

```bash
JUBEN_SCRIPTS="$(dirname "$(mdfind -name '纯剧本.md' | head -1)")" pnpm vitest run packages/script/test/import.test.ts packages/script/test/export.test.ts
```

预期：通过，显示 `Tests 33 passed (33)`。

- [ ] **Step 8: 全部检查一遍并提交**

运行：

```bash
pnpm lint && pnpm test && git add -A && git commit -m "feat(script): 导出 Markdown，导出再导入不变"
```

预期：检查全部通过，提交成功。提交前还会自动跑一遍代码检查、排版和类型检查，不过就提交不了。
