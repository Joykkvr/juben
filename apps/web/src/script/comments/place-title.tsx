import type { Place } from '../places.ts'

interface PlaceTitleProps {
  /** 原文已经删掉的没有。 */
  place: Place | undefined
  onOpen: () => void
}

/** 评论写在剧本的哪一处，点一下跳过去。格标题太长时截短，镜号一直看得到。 */
export function PlaceTitle({ place, onOpen }: PlaceTitleProps) {
  if (!place) return <h3 className="px-1 text-[13px] font-medium text-muted-foreground">原文已删除</h3>
  const [, segment, shot] = /^(.*?)( · 第 \d+ 镜)?$/s.exec(place.label)!
  return (
    <button
      type="button"
      title="跳到这里"
      onClick={onOpen}
      className="flex max-w-full justify-self-start px-1 text-left text-[13px] font-medium hover:underline"
    >
      <span className="truncate">{segment}</span>
      <span className="shrink-0 whitespace-pre">{shot}</span>
    </button>
  )
}
