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
