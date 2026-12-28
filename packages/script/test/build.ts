import type { JSONContent } from '@tiptap/core'
import { scriptSchema } from '../src/index.ts'

/** 测试里拼文档用的小工具。 */
export const text = (value: string, ...marks: string[]): JSONContent =>
  marks.length > 0
    ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) }
    : { type: 'text', text: value }

const inline = (value: string | JSONContent[]): JSONContent[] =>
  typeof value === 'string' ? (value ? [text(value)] : []) : value

export const p = (value: string | JSONContent[], id: string | null = null): JSONContent => ({
  type: 'paragraph',
  attrs: { id },
  content: inline(value),
})

export const h = (level: number, value: string, id: string | null = null): JSONContent => ({
  type: 'heading',
  attrs: { level, id },
  content: inline(value),
})

export const segment = (title: string, id: string | null = null, targetSeconds: number | null = null): JSONContent => ({
  type: 'segment',
  attrs: { id, targetSeconds },
  content: inline(title),
})

export const field = (kind: string, value: string | JSONContent[]): JSONContent => ({
  type: 'field',
  attrs: { kind },
  content: inline(value),
})

export const image = (assetId: string): JSONContent => ({ type: 'shotImage', attrs: { assetId } })

export const shot = (
  attrs: { id?: string | null; seconds?: number | null; size?: string | null },
  ...content: JSONContent[]
): JSONContent => ({
  type: 'shot',
  attrs: { id: null, seconds: null, size: null, ...attrs },
  content,
})

export const docJSON = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

export const doc = (...content: JSONContent[]) => {
  const node = scriptSchema.nodeFromJSON(docJSON(...content))
  node.check()
  return node
}
