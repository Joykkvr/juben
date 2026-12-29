import type { Thread } from '@juben/contract'
import type { Outline } from '@juben/script'
import { useEffect, useMemo, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { useStore } from 'zustand'
import { ListState } from '@/components/shell.tsx'
import { useReturnFocus } from '@/lib/focus.ts'
import type { Opened } from '../editor/editor.ts'
import { knownQuote, placesOf } from '../places.ts'
import type { Place } from '../places.ts'
import { SidePanel } from '../side-panel.tsx'
import { Composer } from './composer.tsx'
import { keyOf } from './drafts.ts'
import type { Writing } from './drafts.ts'
import { PlaceTitle } from './place-title.tsx'
import { ThreadCard } from './thread.tsx'
import { useThreads } from './threads.ts'

interface CommentsPanelProps {
  scriptId: string
  opened: Opened
  outline: Outline
  /** 正在写的那一条。 */
  writing: Writing | null
  onWrite: (writing: Writing | null) => void
  onJump: (blockId: string) => void
  onClose: () => void
}

/** 最上面是正在写的那一条，下面是全部评论，按它们在剧本里的先后排。原文已经删掉的、已经解决的放在最后。 */
export function CommentsPanel(props: CommentsPanelProps) {
  const { scriptId, opened, outline, writing, onWrite, onJump, onClose } = props
  const query = useThreads(scriptId)
  const isOpening = useStore(opened.session.store, ({ phase }) => phase === 'opening')
  // 正文一变，outline 就会变，所以跟着它重算就够了。
  const places = useMemo(() => placesOf(opened.editor.editor.state.doc, outline), [opened, outline])

  const list = useRef<HTMLDivElement>(null)
  // 开始写的时候，下面露出那一块已有的评论，或者正要回复、要改的那一条。
  useEffect(() => {
    if (writing) at(list, writing.of)?.scrollIntoView({ block: writing.kind === 'new' ? 'start' : 'nearest' })
  }, [writing])
  // 发出去的那一条，等它出现在列表里就露出来。
  const sent = useRef<string | null>(null)
  useEffect(() => {
    const row = sent.current && at(list, sent.current)
    if (!row) return
    row.scrollIntoView({ block: 'nearest' })
    sent.current = null
  }, [query.data])

  const threads = query.data ?? []
  const resolved = threads.filter((thread) => thread.resolved)
  const orphans: Thread[] = []
  const byBlock = new Map<string, Thread[]>()
  for (const thread of threads.filter((one) => !one.resolved)) {
    if (!places.has(thread.blockId)) orphans.push(thread)
    else byBlock.set(thread.blockId, [...(byBlock.get(thread.blockId) ?? []), thread])
  }
  const groups = [...byBlock]
    .map(([blockId, items]) => ({ blockId, items, place: places.get(blockId)! }))
    .map((group) => ({ ...group, known: knownQuote(group.place) }))
    .sort((a, b) => a.place.order - b.place.order)

  return (
    <SidePanel
      title="评论"
      onClose={onClose}
      top={
        writing && (
          <ReturnFocus>
            <Composer
              key={keyOf(writing)}
              scriptId={scriptId}
              writing={writing}
              threads={threads}
              places={places}
              onJump={onJump}
              onSend={(id) => (sent.current = id)}
              onCancel={() => onWrite(null)}
            />
          </ReturnFocus>
        )
      }
    >
      <ListState
        query={{ ...query, isPending: query.isPending || isOpening }}
        isEmpty={threads.length === 0}
        empty={
          !writing && (
            <p className="px-1 text-[13px] leading-relaxed">
              还没有评论。选中一段文字，或者点镜头右边的评论按钮，就可以写。
            </p>
          )
        }
      >
        <div ref={list} className="grid grid-cols-[minmax(0,1fr)] gap-5">
          {groups.map(({ blockId, place, items, known }) => (
            <Group key={blockId} blockId={blockId} place={place} onJump={onJump}>
              {items.map((thread) => (
                <ThreadCard key={thread.id} thread={thread} hideQuote={thread.quote === known} onWrite={onWrite} />
              ))}
            </Group>
          ))}
          {orphans.length > 0 && (
            <Group onJump={onJump}>
              {orphans.map((thread) => (
                <ThreadCard key={thread.id} thread={thread} onWrite={onWrite} />
              ))}
            </Group>
          )}
          {resolved.length > 0 && (
            <details>
              <summary className="cursor-pointer px-1 text-[13px] text-muted-foreground">
                已解决 {resolved.length} 条
              </summary>
              <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-5">
                {resolved.map((thread) => (
                  <Group key={thread.id} blockId={thread.blockId} place={places.get(thread.blockId)} onJump={onJump}>
                    <ThreadCard thread={thread} onWrite={onWrite} />
                  </Group>
                ))}
              </div>
            </details>
          )}
        </div>
      </ListState>
    </SidePanel>
  )
}

/** 列表里的某一块或某一条。 */
const at = (list: RefObject<HTMLElement | null>, id: string) => list.current?.querySelector(`[data-at="${id}"]`)

/** 评论框关掉以后，焦点回到打开它之前的地方。从一条换到另一条不算关。 */
const ReturnFocus = ({ children }: { children: ReactNode }) => (
  <div ref={useReturnFocus<HTMLDivElement>()}>{children}</div>
)

interface GroupProps {
  /** 原文已经删掉的，这两样都没有。 */
  blockId?: string
  place?: Place | undefined
  onJump: (blockId: string) => void
  children: ReactNode
}

/** 写在同一处的评论。 */
const Group = ({ blockId, place, onJump, children }: GroupProps) => (
  <section
    data-at={blockId}
    aria-label={place?.label ?? '原文已删除'}
    className="grid scroll-mt-3 grid-cols-[minmax(0,1fr)] gap-2"
  >
    <PlaceTitle place={place} onOpen={() => onJump(blockId!)} />
    {children}
  </section>
)
