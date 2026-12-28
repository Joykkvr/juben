import { Extension, getSchema, mergeAttributes, Node } from '@tiptap/core'
import type { Extensions } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import type { Schema } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { toKind, toSize } from './kinds.ts'
import { parseSeconds } from './seconds.ts'

/** 编号不写进网页，所以复制粘贴出来的内容没有编号，会重新生成。 */
const hidden = { default: null, rendered: false }

/** 时长写进 data-*，在编辑器里复制粘贴时能带上。 */
const secondsIn = (name: string, data: string) => ({
  default: null,
  parseHTML: (el: HTMLElement) => parseSeconds(el.dataset[data] ?? ''),
  renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [`data-${data}`]: attrs[name] } : {}),
})

/** 格：一行标题。targetSeconds 为空表示用整份剧本的默认值。 */
export const Segment = Node.create({
  name: 'segment',
  group: 'block',
  content: 'text*',
  marks: '',
  defining: true,
  addAttributes: () => ({ id: hidden, targetSeconds: secondsIn('targetSeconds', 'target') }),
  parseHTML: () => [{ tag: 'div[data-segment]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-segment': '' }, HTMLAttributes), 0],
})

/**
 * 镜。内容规则故意放得很宽：允许为空、允许同类文字多段、允许任意顺序。
 * 协作库遇到不合规则的节点会直接删掉它，规则越严越容易丢内容。
 */
export const Shot = Node.create({
  name: 'shot',
  group: 'block',
  content: '(field | shotImage)*',
  defining: true,
  isolating: true,
  selectable: false,
  addAttributes: () => ({
    id: hidden,
    seconds: secondsIn('seconds', 'seconds'),
    size: {
      default: null,
      parseHTML: (el: HTMLElement) => toSize(el.dataset.size),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.size ? { 'data-size': attrs.size } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'section[data-shot]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', mergeAttributes({ 'data-shot': '' }, HTMLAttributes), 0],
})

/** 镜里的一段文字。改类型只改 kind，不要换节点，否则别人正在输入的字会丢。 */
export const Field = Node.create({
  name: 'field',
  content: 'text*',
  marks: 'bold italic',
  defining: true,
  addAttributes: () => ({
    kind: {
      default: 'visual',
      parseHTML: (el: HTMLElement) => toKind(el.dataset.kind),
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-kind': attrs.kind }),
    },
  }),
  parseHTML: () => [{ tag: 'p[data-kind]', priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ['p', HTMLAttributes, 0],
})

/** 参考图，只记图片编号，图片文件由主机保存。 */
export const ShotImage = Node.create({
  name: 'shotImage',
  atom: true,
  selectable: false,
  addAttributes: () => ({
    assetId: {
      default: null,
      parseHTML: (el: HTMLElement) => el.dataset.asset ?? null,
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-asset': attrs.assetId }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-asset]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes],
})

/** 段落和标题的永久编号，评论靠它定位。分段时新的一段不继承编号。 */
export const BlockId = Extension.create({
  name: 'blockId',
  addGlobalAttributes: () => [
    { types: ['paragraph', 'heading'], attributes: { id: { ...hidden, keepOnSplit: false } } },
  ],
})

export interface NodeOverrides {
  segment?: Node
  shot?: Node
  field?: Node
  shotImage?: Node
}

/** 编辑器和主机共用的扩展。页面通过 overrides 换上带界面的版本，结构不变。 */
export function createExtensions(overrides: NodeOverrides = {}): Extensions {
  return [
    StarterKit.configure({
      // 撤销由协作功能负责；自动补尾段会让每个人各补一段；下划线没有 Markdown 写法。
      undoRedo: false,
      trailingNode: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: false, linkOnPaste: false },
    }),
    TableKit.configure({ table: { resizable: false } }),
    BlockId,
    overrides.segment ?? Segment,
    overrides.shot ?? Shot,
    overrides.field ?? Field,
    overrides.shotImage ?? ShotImage,
  ]
}

export const scriptSchema: Schema = getSchema(createExtensions())
