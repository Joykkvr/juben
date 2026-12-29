import type { Thread } from '@juben/contract'
import { newId } from '@juben/script'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Quoted } from '../editor/quotes.ts'

/** 正在写哪一条：给哪一块写新评论，回复哪一条，或者改自己写过的哪一条。 */
export interface Writing {
  kind: 'new' | 'reply' | 'edit'
  /** 那一块或那一条的编号。 */
  of: string
}

/** 写了还没发出去的一条。发出去了，或者不改了，就没有了。 */
export interface Draft {
  /** 发出去以后的编号。没等到主机回应、再发一次时不变，主机靠它认出是同一条。 */
  id: string
  text: string
  /** 新评论引用的原文。 */
  quote: string
}

type Drafts = Record<string, Draft | undefined>

const NAME = 'juben:drafts'

/** 存在这台电脑上。关上面板、换个视图、没发出去、刷新页面、关掉窗口，都还在。 */
const useDrafts = create(persist<Drafts>(() => ({}), { name: NAME, merge: (saved) => (saved ?? {}) as Drafts }))
// 开着几个窗口时，别的窗口里写的也要跟上，不然这边一存就把它盖掉了。
addEventListener('storage', ({ key }) => {
  if (key === NAME) void useDrafts.persist.rehydrate()
})

export const keyOf = ({ kind, of }: Writing): string => `${kind}:${of}`
export const useDraft = (writing: Writing): Draft | undefined => useDrafts((drafts) => drafts[keyOf(writing)])
export const useHasDraft = (writing: Writing | null): boolean =>
  useDrafts((drafts) => writing !== null && drafts[keyOf(writing)] !== undefined)

export function saveDraft(writing: Writing, change: Partial<Draft>): void {
  const key = keyOf(writing)
  useDrafts.setState((drafts) => ({ [key]: { id: newId(), text: '', quote: '', ...drafts[key], ...change } }))
}

/** 发出去了的，传当时的草稿进来：等回应的时候又改过，就留着再发一次，主机会把那一条换成新的。 */
export function dropDraft(writing: Writing, sent?: Draft): void {
  const key = keyOf(writing)
  if (!sent || useDrafts.getState()[key]?.text === sent.text) useDrafts.setState({ [key]: undefined })
}

/** 主机其实收下了、只是回应没送到的，看到它出现在评论里，草稿就不用留了。 */
export function dropReceived(threads: readonly Thread[]): void {
  const bodies = new Map(threads.flatMap((thread) => [thread, ...thread.replies]).map(({ id, body }) => [id, body]))
  for (const [key, draft] of Object.entries(useDrafts.getState())) {
    if (draft && bodies.get(draft.id) === draft.text.trim()) useDrafts.setState({ [key]: undefined })
  }
}

/** 开始写。上次写到一半的接着写，没写过的从 fresh 开始。 */
export function startWriting(writing: Writing, fresh: Partial<Draft> = {}): Writing {
  if (!useDrafts.getState()[keyOf(writing)]?.text.trim()) saveDraft(writing, fresh)
  return writing
}

/** 给这一块写评论。写到一半的，引用的还是当时的原文，除非这次又选了别的字。 */
export function startComment({ blockId, quote, isSelected }: Quoted): Writing {
  const writing = startWriting({ kind: 'new', of: blockId }, { quote })
  if (isSelected) saveDraft(writing, { quote })
  return writing
}
