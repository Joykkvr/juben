import type { EditorView } from '@tiptap/pm/view'
import { h } from './dom.ts'

/** 滚动区边缘这么近时自动滚动。 */
const EDGE = 60

/** 拖动时每一个能放的位置：放到第 index 个内容块之前，线画在 y。 */
function dropPoints(view: EditorView): { index: number; y: number }[] {
  const boxes: DOMRect[] = []
  view.state.doc.forEach((_node, pos) => boxes.push((view.nodeDOM(pos) as HTMLElement).getBoundingClientRect()))
  return [...boxes.map((box, index) => ({ index, y: box.top })), { index: boxes.length, y: boxes.at(-1)!.bottom }]
}

/** 拖动内容块。松开时调用 drop(index)，表示放到第 index 个内容块之前；按 Esc 取消。 */
export function startDrag(
  view: EditorView,
  scroller: HTMLElement,
  event: PointerEvent,
  drop: (index: number) => void,
): void {
  if (event.button !== 0 || !view.editable) return
  event.preventDefault()
  const line = h('div', { className: 'drop-line' })
  let pointer = event.clientY
  let target: number | null = null
  let frame = 0

  const follow = () => {
    const area = scroller.getBoundingClientRect()
    const overTop = area.top + EDGE - pointer
    const overBottom = pointer - (area.bottom - EDGE)
    if (overTop > 0) scroller.scrollTop -= Math.min(20, overTop / 3)
    else if (overBottom > 0) scroller.scrollTop += Math.min(20, overBottom / 3)

    const points = dropPoints(view)
    const nearest = points.reduce(
      (best, point) => (Math.abs(point.y - pointer) < Math.abs(best.y - pointer) ? point : best),
      points[0]!,
    )
    target = nearest.index
    const box = view.dom.getBoundingClientRect()
    Object.assign(line.style, { top: `${nearest.y}px`, left: `${box.left}px`, width: `${box.width}px` })
    frame = requestAnimationFrame(follow)
  }
  const finish = (commit: boolean) => {
    cancelAnimationFrame(frame)
    line.remove()
    document.body.classList.remove('is-dragging')
    controller.abort()
    if (commit && target !== null) drop(target)
  }
  const controller = new AbortController()
  const { signal } = controller
  window.addEventListener('pointermove', (move) => (pointer = move.clientY), { signal })
  window.addEventListener('pointerup', () => finish(true), { signal })
  window.addEventListener('pointercancel', () => finish(false), { signal })
  window.addEventListener('keydown', (press) => press.key === 'Escape' && finish(false), { signal })
  document.body.append(line)
  document.body.classList.add('is-dragging')
  follow()
}
