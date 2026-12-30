import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type * as Y from 'yjs'
import { newId } from './ids.ts'
import type { FieldKind, ShotSize } from './kinds.ts'
import { scriptSchema } from './nodes.ts'
import { insertBlocks } from './rewrite.ts'
import { toTenths } from './seconds.ts'
import { contentOf } from './ydoc.ts'

/** AI 写好的分镜和发布文案，已经核对过格式。 */
export interface Storyboard {
  segments: { title: string; shots: StoryboardShot[] }[]
  /** 话题不带井号。 */
  post: { title: string; body: string; tags: string[] }
}

export interface StoryboardShot {
  size: ShotSize | null
  seconds: number
  visual: string
  camera: string
  sound: string
  /** 「谁：说什么」，一句一条。 */
  dialogue: string[]
}

/** 发布文案前面的那行标题。靠它认出哪一段是文案，标题改成别的就认不出了。 */
export const POST_TITLE = '发布文案'

interface Parts {
  /** 第一格前面的文字，不算发布文案。 */
  story: PMNode[]
  /** 发布文案，不带标题那一行。没有时为 null。 */
  post: PMNode[] | null
}

/** 分出小故事和发布文案。文案到同级的标题、格或镜为止，写在剧本最后的也算。 */
export function partsOf(doc: PMNode): Parts {
  const story: PMNode[] = []
  let post: PMNode[] | null = null
  let isBefore = true
  /** 正在文案里面时，是它那行标题的级别。 */
  let level = 0
  doc.forEach((node) => {
    const { name } = node.type
    if (name === 'segment' || name === 'shot') {
      isBefore = false
      level = 0
      return
    }
    const own = name === 'heading' ? Number(node.attrs.level) : null
    if (own !== null && (level === 0 || own <= level)) {
      level = node.textContent.trim() === POST_TITLE ? own : 0
      if (level > 0) {
        post ??= []
        return
      }
    }
    if (level > 0) post!.push(node)
    else if (isBefore) story.push(node)
  })
  return { story, post }
}

/** 一段一行。 */
export const textOf = (nodes: readonly PMNode[]): string =>
  nodes
    .map((node) => node.textBetween(0, node.content.size, '\n', '\n'))
    .join('\n')
    .trim()

/** 已经有镜头或者文案了。再让 AI 写就另建一份，免得混在一起。 */
export const isWritten = (doc: PMNode): boolean =>
  partsOf(doc).post !== null || doc.children.some(({ type }) => type.name === 'shot')

/** 每镜最少 0.5 秒。 */
const LEAST_TENTHS = 5

/**
 * 按比例调整，让合计正好等于目标。每镜先留最少的，剩下的再分，所以本来就对的不会变。
 * 目标短到不够分时，每镜最少的也跟着变短。
 */
export function fitSeconds(seconds: readonly number[], target: number): number[] {
  const total = toTenths(target)
  const least = Math.min(LEAST_TENTHS, Math.floor(total / seconds.length))
  const extras = seconds.map((value) => Math.max(0, value * 10 - least))
  const sum = extras.reduce((all, extra) => all + extra, 0)
  const spare = total - least * seconds.length
  // 取整的是累计到这一镜的时长，不是这一镜自己的，误差就不会越攒越多。
  let exact = 0
  let given = 0
  return extras.map((extra) => {
    exact += least + spare * (sum > 0 ? extra / sum : 1 / seconds.length)
    const own = Math.round(exact) - given
    given += own
    return own / 10
  })
}

/** 换行变成空格。看不见的控制符、残缺的字也去掉，它们会弄坏导出的 Excel。 */
const oneLine = (text: string): string => text.replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF\s]+/gu, ' ').trim()
const linesOf = (text: string): string[] =>
  text
    .split(/[\n\r]+/)
    .map(oneLine)
    .filter(Boolean)

/** 都当普通文字放进去，里面的 Markdown 和网页代码不起作用。 */
const plain = (text: string): JSONContent[] => (text ? [{ type: 'text', text }] : [])
const paragraph = (text: string): JSONContent => ({ type: 'paragraph', attrs: { id: newId() }, content: plain(text) })

/** 一段普通文字变成剧本的正文，一行一段。 */
export const plainDoc = (text: string): JSONContent => ({ type: 'doc', content: linesOf(text).map(paragraph) })

function postBlocks({ title, body, tags }: Storyboard['post']): JSONContent[] {
  const lines = [oneLine(title), ...linesOf(body), oneLine(tags.map((tag) => `#${tag}`).join(' '))]
  return [
    { type: 'heading', attrs: { id: newId(), level: 2 }, content: plain(POST_TITLE) },
    ...lines.filter(Boolean).map(paragraph),
  ]
}

function shotBlock({ size, visual, camera, sound, dialogue }: StoryboardShot, seconds: number): JSONContent {
  const texts: [FieldKind, string][] = [
    ...linesOf(visual).map((line): [FieldKind, string] => ['visual', line]),
    ['camera', oneLine(camera)],
    ['sound', oneLine(sound)],
    ...dialogue.flatMap(linesOf).map((line): [FieldKind, string] => ['dialogue', line]),
  ]
  const field = ([kind, text]: [FieldKind, string]) => ({ type: 'field', attrs: { kind }, content: plain(text) })
  // 没写的镜头和音效留空位在最后，和导入、新建一镜时一样。
  const [filled, empty] = [texts.filter(([, text]) => text), texts.filter(([, text]) => !text)]
  return {
    type: 'shot',
    attrs: { id: newId(), size, seconds },
    content: [...filled, ...empty].map(field),
  }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** 字母由这里加，AI 自己写的去掉。 */
function segmentBlocks({ title, shots }: Storyboard['segments'][number], no: number, target: number): JSONContent[] {
  const name = oneLine(title).replace(/^[A-Z]\s*[·・.、:：]\s*/, '')
  const seconds = fitSeconds(
    shots.map((shot) => shot.seconds),
    target,
  )
  return [
    {
      type: 'segment',
      attrs: { id: newId(), targetSeconds: null },
      content: plain([LETTERS[no], name].filter(Boolean).join(' · ')),
    },
    ...shots.map((shot, i) => shotBlock(shot, seconds[i]!)),
  ]
}

/**
 * 文案放到第一格前面，分镜接在最后。已有的内容一个都不动。target 是每格默认的目标时长。
 * 返回新放进去的第一格的编号。
 */
export function insertStoryboard(ydoc: Y.Doc, { segments, post }: Storyboard, target: number): string {
  const names = contentOf(ydoc)
    .toArray()
    .map((block) => (block as Y.XmlElement).nodeName)
  const existing = names.filter((name) => name === 'segment').length
  const first = names.findIndex((name) => name === 'segment' || name === 'shot')
  const toNodes = (blocks: JSONContent[]) => blocks.map((block) => scriptSchema.nodeFromJSON(block))
  // 都准备好了再动手，不会只放进去一半。
  const board = toNodes(segments.flatMap((segment, i) => segmentBlocks(segment, existing + i, target)))
  const intro = toNodes(postBlocks(post))
  ydoc.transact(() => {
    insertBlocks(ydoc, names.length, board)
    insertBlocks(ydoc, first === -1 ? names.length : first, intro)
  })
  return board[0]!.attrs.id as string
}
