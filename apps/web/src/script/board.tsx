import { paths } from '@juben/contract'
import { formatSeconds, formatTotal } from '@juben/script'
import type { Outline } from '@juben/script'
import { memo, useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/cn.ts'
import { CommentMark } from './comments/mark.tsx'

interface BoardProps {
  outline: Outline
  /** 打开时先滚到这一块。 */
  startAt: string | null
  /** 每个内容块有几条没解决的评论。 */
  comments: ReadonlyMap<string, number>
  onOpen: (shotId: string) => void
  onComments: (blockId: string) => void
}

/** 故事板：每镜一张卡片。第一期只看不改，点卡片回到分镜表的那一镜。 */
export function Board({ outline, startAt, comments, onOpen, onComments }: BoardProps) {
  const board = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (startAt) board.current!.querySelector(`[data-id="${startAt}"]`)?.scrollIntoView({ block: 'start' })
    // 只在打开时滚一次，以后内容变了不能把人拉走。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={board} data-board className="h-full overflow-auto px-6 pb-24">
      {outline.shotCount === 0 && (
        <p className="py-16 text-center text-muted-foreground">还没有镜头，先到「剧本」里写，或在「分镜表」里加</p>
      )}
      {outline.segments.map((segment) => (
        <section key={segment.id ?? 'ungrouped'} data-id={segment.id} className="mb-6">
          <h2 className="group sticky top-0 z-10 flex items-center gap-4 bg-background py-3 font-semibold">
            <span className="min-w-0 flex-1 truncate">{segment.title || '没有标题的格'}</span>
            <span
              className={cn(
                'text-[13px] font-normal tabular-nums',
                segment.status === 'mismatch' || segment.status === 'missing'
                  ? 'text-destructive'
                  : 'text-muted-foreground',
              )}
            >
              合计 {formatTotal(segment.totalTenths)} / {formatTotal(segment.targetTenths)} 秒
            </span>
            {segment.id && (
              <CommentMark
                count={comments.get(segment.id) ?? 0}
                className="-my-1"
                onClick={() => onComments(segment.id!)}
              />
            )}
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
            {segment.shots.map(({ id, no, seconds, size, images, texts }) => (
              <Card
                key={id}
                id={id}
                no={no}
                time={seconds === null ? '没填时长' : `${formatSeconds(seconds)} 秒`}
                size={size ?? ''}
                cover={images[0] ?? ''}
                text={texts.visual.join('\n')}
                comments={comments.get(id) ?? 0}
                onOpen={onOpen}
                onComments={onComments}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

interface CardProps {
  id: string
  no: number
  time: string
  size: string
  cover: string
  text: string
  comments: number
  onOpen: (shotId: string) => void
  onComments: (shotId: string) => void
}

const Card = memo(function Card({ id, no, time, size, cover, text, comments, onOpen, onComments }: CardProps) {
  return (
    <li className="group relative">
      <button
        type="button"
        data-id={id}
        onClick={() => onOpen(id)}
        className="grid h-full w-full scroll-mt-12 content-start gap-2 rounded-lg border bg-card p-2.5 text-left hover:border-input"
      >
        <span className="grid aspect-video place-items-center overflow-hidden rounded-md bg-secondary text-[13px] text-muted-foreground">
          {cover ? (
            <img src={paths.thumbnail(cover)} alt="" loading="lazy" className="size-full object-contain" />
          ) : (
            '没有参考图'
          )}
        </span>
        <span className="flex gap-2 text-[13px] text-muted-foreground tabular-nums">
          <b className="text-foreground">{no}</b>
          {size && <span>{size}</span>}
          <span className="ml-auto">{time}</span>
        </span>
        <span className="line-clamp-4 text-[13px] leading-relaxed whitespace-pre-line">{text}</span>
      </button>
      <CommentMark count={comments} className="absolute top-4 right-4" onClick={() => onComments(id)} />
    </li>
  )
})

/** 故事板最上面看得见的那张卡片，换到别的视图时停在它那里。 */
export function topCard(): string | null {
  const board = document.querySelector('[data-board]')
  if (!board) return null
  const { top } = board.getBoundingClientRect()
  const cards = [...board.querySelectorAll<HTMLElement>('button[data-id]')]
  return cards.find((card) => card.getBoundingClientRect().bottom > top + 48)?.dataset.id ?? null
}
