import type { TiptapEditorHTMLElement } from '@tiptap/core'
import { useLayoutEffect, useRef, useState } from 'react'

/** 现在焦点在哪。在菜单里时，算打开菜单的那个按钮，因为菜单马上就关了。 */
export function focusedElement(): HTMLElement | null {
  const { activeElement } = document
  const menu = activeElement?.closest('[role=menu]')
  return menu ? document.getElementById(menu.getAttribute('aria-labelledby')!) : (activeElement as HTMLElement | null)
}

/** 把焦点还回去。正文要由编辑器来拿：这期间正文改过的话，浏览器记的光标位置就不对了。 */
export function giveBack(element: TiptapEditorHTMLElement | null): void {
  if (element?.editor) element.editor.view.focus()
  else element?.focus({ preventScroll: true })
}

/** 面板、评论框关掉以后，焦点还给打开它之前的地方，不然键盘就没处用了。已经点到别处去的不动。 */
export function useReturnFocus<T extends HTMLElement>() {
  const box = useRef<T>(null)
  const [opener] = useState(focusedElement)
  useLayoutEffect(() => {
    const element = box.current!
    return () => {
      const { activeElement } = document
      if (activeElement === document.body || element.contains(activeElement)) giveBack(opener)
    }
  }, [opener])
  return box
}
