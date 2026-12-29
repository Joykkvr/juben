import { MAX_QUOTE_LENGTH } from '@juben/contract'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorState } from '@tiptap/pm/state'
import { blockIdAt, findBlock } from './blocks.ts'

/** 评论时记下的原文，和它挂在哪一块上。 */
export interface Quoted {
  blockId: string
  quote: string
  /** 引用的是选中的那几个字，不是这一块开头的字。 */
  isSelected: boolean
}

const textIn = (node: PMNode, from: number, to: number): string =>
  node
    .textBetween(from, to, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ''))
    .trim()
    .slice(0, MAX_QUOTE_LENGTH)
    // 别把一个表情切成两半。
    .replace(/[\uD800-\uDBFF]$/, '')

/** 没有选中文字就写评论时，引用这一块开头的文字。 */
export const wholeQuote = (block: PMNode): string => textIn(block, 0, block.content.size)

/** 选中的文字，挂在开头所在的那一块上。没有选中时是 null。 */
export function selectedQuote({ doc, selection }: EditorState): Quoted | null {
  const { empty, $from, from, to } = selection
  const blockId = empty ? null : blockIdAt($from)
  const quote = blockId ? textIn(doc, from, to) : ''
  return blockId && quote ? { blockId, quote, isSelected: true } : null
}

/** 给这一块写评论时的原文：选中了里面的文字就用它。 */
export function quoteIn(state: EditorState, blockId: string): Quoted {
  const selected = selectedQuote(state)
  if (selected?.blockId === blockId) return selected
  const pos = findBlock(state.doc, blockId)
  return { blockId, quote: pos === null ? '' : wholeQuote(state.doc.nodeAt(pos)!), isSelected: false }
}

/** 说明文字右边的评论条数是样式表画出来的，不是网页元素，点的时候按位置判断。 */
export const quoteMarksPlugin = (open: (blockId: string) => void): Plugin =>
  new Plugin({
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          const block = (event.target as Element).closest<HTMLElement>('[data-comments]')
          if (!block || !isOnMark(block, event)) return false
          event.preventDefault()
          open(blockIdAt(view.state.doc.resolve(view.posAtDOM(block, 0)))!)
          return true
        },
      },
    },
  })

function isOnMark(block: HTMLElement, { clientX, clientY }: MouseEvent): boolean {
  const { right, top, width, height } = getComputedStyle(block, '::before')
  const box = block.getBoundingClientRect()
  const x = box.right - parseFloat(right) - clientX
  const y = clientY - box.top - parseFloat(top)
  return x >= 0 && x <= parseFloat(width) && y >= 0 && y <= parseFloat(height)
}
