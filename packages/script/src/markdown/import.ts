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
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i]!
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
  return { title, defaultTarget, doc: { type: 'doc', content: finish(content) } }
}

/** 粘贴进已有的剧本时用：一级标题留成一行标题，原文写明的默认目标时长记到每一格上。 */
export function importInto(markdown: string, scriptDefault: number): JSONContent[] {
  const { title, statedDefault, content } = parse(markdown)
  setTargets(content, scriptDefault, statedDefault)
  const heading = title ? [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] }] : []
  return finish([...heading, ...content])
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
    if (text.trim()) for (const node of parseNotes(text)) content.push(node)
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

/** 每段文字、每个标题带上编号。里面空着的（表格的空格子、空的一项）照原样留着，再塞东西就不合结构了。 */
export const withBlockIds = (content: JSONContent[]): JSONContent[] =>
  content.map((node) => {
    if (node.type === 'paragraph' || node.type === 'heading') return { ...node, attrs: { ...node.attrs, id: newId() } }
    if (!node.content || node.type === 'shot' || node.type === 'segment') return node
    return { ...node, content: withBlockIds(node.content) }
  })

/** 什么内容都没有时，放一个空段落。 */
const finish = (content: JSONContent[]): JSONContent[] =>
  withBlockIds(content.length > 0 ? content : [{ type: 'paragraph' }])
