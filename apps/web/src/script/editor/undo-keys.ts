import type { ScriptUndoManager } from '@juben/script'
import { isMacOS } from '@tiptap/core'
import type { Editor } from '@tiptap/core'

type Direction = 'undo' | 'redo'

/** 焦点在这些地方时，撤销的是它们自己的内容，不动正文。 */
const SEPARATE = 'input:not([type=checkbox]), textarea, [role=dialog], [role=alertdialog]'
const isSeparate = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(SEPARATE) !== null

function directionOf(event: KeyboardEvent): Direction | null {
  if (event.altKey || !(isMacOS() ? event.metaKey : event.ctrlKey)) return null
  const key = event.key.toLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  // Mac 上 ⌘Y 是浏览器的历史记录。
  return key === 'y' && !isMacOS() ? 'redo' : null
}

/**
 * 撤销和重做一律走剧本自己的记录，焦点不在正文里也一样。返回取消监听的函数。
 *
 * 勾选、改景别、填时长以后，焦点在那个控件上，编辑器收不到快捷键，浏览器就会用它自己的撤销来改正文。
 * 它只记得自己打过的字和当时的位置：撤的不是刚做的那一步，别人改过同一段时还会删错字。
 */
export function followUndoKeys(editor: Editor, undo: ScriptUndoManager): () => void {
  const { view } = editor
  const step = (event: Event, direction: Direction) => {
    event.preventDefault()
    // 看故事板时正文藏起来了，不去改看不见的东西。拼音还没选成字时也先不动。
    if (editor.isEditable && !view.composing && view.dom.checkVisibility()) undo[direction]()
  }
  const onKey = (event: KeyboardEvent) => {
    const direction = directionOf(event)
    // 焦点在正文里而且有可撤的，编辑器已经处理过了。
    if (!direction || event.defaultPrevented || event.isComposing || isSeparate(event.target)) return
    step(event, direction)
  }
  window.addEventListener('keydown', onKey)
  // 在浏览器的「编辑」菜单里点撤销，或者在输入框里撤到头还接着按，会走到这里。
  view.dom.addEventListener('beforeinput', (event) => {
    const direction = event.inputType === 'historyUndo' ? 'undo' : event.inputType === 'historyRedo' ? 'redo' : null
    if (!direction || isSeparate(event.target)) return
    if (isSeparate(document.activeElement)) event.preventDefault()
    else step(event, direction)
  })
  return () => window.removeEventListener('keydown', onKey)
}
