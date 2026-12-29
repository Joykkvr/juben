import { api } from '@juben/contract'
import type { Thread } from '@juben/contract'
import type { Outline } from '@juben/script'
import { useEffect, useMemo, useRef } from 'react'
import type { ReactNode, Ref } from 'react'
import { useStore } from 'zustand'
import { ListState } from '@/components/shell.tsx'
import { call } from '@/lib/api.ts'
import type { Opened } from '../editor/editor.ts'
import { wholeQuote } from '../editor/quotes.ts'
import { placesOf } from '../places.ts'
import { SidePanel } from '../side-panel.tsx'
import { Composer } from './composer.tsx'
import { Quote, ThreadCard } from './thread.tsx'
import { useThreads } from './threads.ts'

/** 正要给哪一块写评论，和它的原文。 */
export interface CommentTarget {
  blockId: string
  quote: string
}

interface CommentsPanelProps {
  scriptId: string
  opened: Opened
  outline: Outline
  target: CommentTarget | null
  onTarget: (target: CommentTarget | null) => void
  onJump: (blockId: string) => void
  onClose: () => void
}

/** 全部评论，按它们在剧本里的先后排。原文已经删掉的、已经解决的放在最后。 */
export function CommentsPanel({ scriptId, opened, outline, target, onTarget, onJump, onClose }: CommentsPanelProps) {
  const query = useThreads(scriptId)
  const isOpening = useStore(opened.session.store, ({ phase }) => phase === 'opening')
  // 正文一变，outline 就会变，所以跟着它重算就够了。
  const places = useMemo(() => placesOf(opened.editor.editor.state.doc, outline), [opened, outline])

  const active = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!target) return
    active.current?.scrollIntoView({ block: 'start' })
    active.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }, [target])

  const threads = query.data ?? []
  const resolved = threads.filter((thread) => thread.resolved)
  const orphans: Thread[] = []
  const byBlock = new Map<string, Thread[]>()
  if (target && places.has(target.blockId)) byBlock.set(target.blockId, [])
  for (const thread of threads.filter((one) => !one.resolved)) {
    if (!places.has(thread.blockId)) orphans.push(thread)
    else byBlock.set(thread.blockId, [...(byBlock.get(thread.blockId) ?? []), thread])
  }
  const groups = [...byBlock]
    .map(([blockId, items]) => ({ blockId, items, ...places.get(blockId)! }))
    // 引用的就是这一块现在的文字，名字也说清了是哪里，就不用再写一遍。
    .map((group) => ({ ...group, known: group.isNamed ? wholeQuote(group.node) : null }))
    .sort((a, b) => a.order - b.order)
  // 写到一半，这一块被别人删了：输入框挪到「原文已删除」下面，字还在，也还能发。
  const isOrphan = target !== null && !places.has(target.blockId)

  const newComment = (known: string | null) =>
    target && (
      <div className="grid gap-2 rounded-lg border bg-card p-3 text-[13px]">
        {target.quote && target.quote !== known && <Quote>{target.quote}</Quote>}
        <Composer
          key={target.blockId}
          draft={`new:${target.blockId}`}
          placeholder="写评论"
          action="评论"
          onSend={(body) => call(api.createComment, { params: { id: scriptId }, body: { ...target, body } })}
          onClose={() => onTarget(null)}
        />
      </div>
    )

  return (
    <SidePanel title="评论" onClose={onClose}>
      <ListState
        query={{ ...query, isPending: query.isPending || isOpening }}
        isEmpty={threads.length === 0 && !target}
        empty={
          <p className="px-1 text-[13px] leading-relaxed">
            还没有评论。选中一段文字，或者点镜头右边的评论按钮，就可以写。
          </p>
        }
      >
        <div className="grid gap-5">
          {groups.map(({ blockId, label, items, known }) => (
            <Group
              key={blockId}
              ref={target?.blockId === blockId ? active : null}
              title={label}
              onOpen={() => onJump(blockId)}
            >
              {target?.blockId === blockId && newComment(known)}
              {items.map((thread) => (
                <ThreadCard key={thread.id} thread={thread} hideQuote={thread.quote === known} />
              ))}
            </Group>
          ))}
          {(orphans.length > 0 || isOrphan) && (
            <Group ref={isOrphan ? active : null} title="原文已删除">
              {isOrphan && newComment(null)}
              {orphans.map((thread) => (
                <ThreadCard key={thread.id} thread={thread} />
              ))}
            </Group>
          )}
          {resolved.length > 0 && (
            <details>
              <summary className="cursor-pointer px-1 text-[13px] text-muted-foreground">
                已解决 {resolved.length} 条
              </summary>
              <div className="mt-3 grid gap-5">
                {resolved.map((thread) => {
                  const place = places.get(thread.blockId)
                  return (
                    <Group
                      key={thread.id}
                      title={place?.label ?? '原文已删除'}
                      {...(place ? { onOpen: () => onJump(thread.blockId) } : {})}
                    >
                      <ThreadCard thread={thread} />
                    </Group>
                  )
                })}
              </div>
            </details>
          )}
        </div>
      </ListState>
    </SidePanel>
  )
}

interface GroupProps {
  ref?: Ref<HTMLElement>
  title: string
  /** 点标题跳到正文里的那一块。原文已经删掉的没有。 */
  onOpen?: () => void
  children: ReactNode
}

const Group = ({ ref, title, onOpen, children }: GroupProps) => (
  <section ref={ref} aria-label={title} className="grid scroll-mt-3 gap-2">
    {onOpen ? (
      <button
        type="button"
        title="跳到这里"
        onClick={onOpen}
        className="justify-self-start truncate px-1 text-left text-[13px] font-medium hover:underline"
      >
        {title}
      </button>
    ) : (
      <h3 className="px-1 text-[13px] font-medium text-muted-foreground">{title}</h3>
    )}
    {children}
  </section>
)
