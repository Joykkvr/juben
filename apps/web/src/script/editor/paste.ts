import { IMAGE_TYPES } from '@juben/contract'
import { matchShotMarker, toKind } from '@juben/script'
import { Fragment, Slice } from '@tiptap/pm/model'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { shotAround, toFields } from './commands.ts'

export interface PasteUi {
  /** 粘贴的文字里有镜头标记，问一下怎么处理。 */
  askShots(text: string): void
  /** 图片放进这一镜。 */
  addImages(shotId: string, files: File[]): void
}

export const imagesIn = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter((file) => (IMAGE_TYPES as readonly string[]).includes(file.type))

const hasMarkers = (text: string): boolean => text.split('\n').some((line) => matchShotMarker(line.trim()) !== null)

/** 按普通文字粘贴时用，跳过询问。 */
let asPlain = false
export function pastePlain(view: EditorView, text: string): void {
  asPlain = true
  try {
    view.pasteText(text)
  } finally {
    asPlain = false
  }
}

export const pastePlugin = (ui: PasteUi): Plugin =>
  new Plugin({
    props: {
      handlePaste(view, event, slice) {
        const shot = shotAround(view.state.selection.$from)
        const images = imagesIn(event.clipboardData)
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (images.length > 0 && !text) {
          if (shot) ui.addImages(String(shot.attrs.id), images)
          return true
        }
        const copiedHere = event.clipboardData?.getData('text/html').includes('data-pm-slice') ?? false
        if (!asPlain && !copiedHere && hasMarkers(text)) {
          ui.askShots(text)
          return true
        }
        return pasteIntoField(view, slice)
      },
    },
  })

/** 图片拖到哪一镜上就放进哪一镜，落在按钮和输入框上也算。这些控件不归编辑器管，所以直接监听网页事件。 */
export function dropImage(view: EditorView, event: DragEvent, ui: PasteUi): void {
  const images = imagesIn(event.dataTransfer)
  const dom = (event.target as Element).closest('.shot')
  if (images.length === 0 || !dom) return
  event.preventDefault()
  const shot = shotAround(view.state.doc.resolve(view.posAtDOM(dom, 0)))
  if (shot) ui.addImages(String(shot.attrs.id), images)
}

/** 在镜里粘贴多段文字：每段变成同一类的一段，不跑到镜外面去。整镜的内容照常粘贴。 */
function pasteIntoField(view: EditorView, slice: Slice): boolean {
  const { $from, $to } = view.state.selection
  if ($from.parent.type.name !== 'field' || !$from.sameParent($to)) return false
  const lines: PMNode[] = []
  let hasShot = false
  slice.content.descendants((node) => {
    if (node.type.name === 'shot' && slice.openStart === 0) hasShot = true
    if (!node.isTextblock) return true
    lines.push(...toFields(view.state.schema, node.content, toKind($from.parent.attrs.kind)))
    return false
  })
  if (hasShot || lines.length === 0) return false
  view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(lines), 1, 1)).scrollIntoView())
  return true
}
