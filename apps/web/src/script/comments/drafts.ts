import { create } from 'zustand'

/**
 * 写了还没发出去的评论，按「给哪一块的」分开存。
 * 关上面板、换个视图、没发出去，都还在；刷新页面才没有。
 */
export const useDrafts = create<Record<string, string | undefined>>(() => ({}))

export const saveDraft = (key: string, text: string): void => useDrafts.setState({ [key]: text })
export const dropDraft = (key: string): void => useDrafts.setState({ [key]: undefined })
