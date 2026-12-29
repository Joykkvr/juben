import { api } from '@juben/contract'
import type { Thread } from '@juben/contract'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Textarea } from '@/components/ui/input.tsx'
import { call, useAction } from '@/lib/api.ts'
import { knownQuote } from '../places.ts'
import type { Place } from '../places.ts'
import { dropDraft, saveDraft, useDraft } from './drafts.ts'
import type { Draft, Writing } from './drafts.ts'
import { PlaceTitle } from './place-title.tsx'
import { Quote } from './thread.tsx'

const NAMES = {
  new: { placeholder: '写评论', action: '评论' },
  reply: { placeholder: '回复', action: '回复' },
  edit: { placeholder: '修改评论', action: '保存' },
}

function post(scriptId: string, { kind, of }: Writing, { id, text: body, quote }: Draft): Promise<unknown> {
  if (kind === 'new')
    return call(api.createComment, { params: { id: scriptId }, body: { id, blockId: of, quote, body } })
  if (kind === 'reply') return call(api.replyComment, { params: { id: of }, body: { id, body } })
  return call(api.editComment, { params: { id: of }, body: { body } })
}

/** 写到一半，要回复、要改的那一条被人删了，或者标记已解决了。 */
function whyNot({ kind, of }: Writing, threads: readonly Thread[]): string | null {
  if (kind === 'new') return null
  const thread = threads.find(({ id }) => id === of)
  if (kind === 'reply' && thread?.resolved) return '这条评论刚标记为已解决，重新打开以后才能回复。写的字还在。'
  const isThere =
    kind === 'reply'
      ? thread
      : threads.some((one) => [one, ...one.replies].some(({ id, body }) => id === of && body !== null))
  return isThere ? null : '这条评论刚被删了，发不出去了。写的字还在，要用可以先复制走。'
}

interface ComposerProps {
  scriptId: string
  writing: Writing
  threads: readonly Thread[]
  places: ReadonlyMap<string, Place>
  onJump: (blockId: string) => void
  /** 要发出去了，这是它的编号。 */
  onSend: (id: string) => void
  onCancel: () => void
}

/** 正在写的那一条，固定在面板最上面。下面的评论怎么变，写到一半的字、拼音和光标都不受影响。 */
export function Composer({ scriptId, writing, threads, places, onJump, onSend, onCancel }: ComposerProps) {
  const { kind, of } = writing
  const { placeholder, action } = NAMES[kind]
  const { run, isPending } = useAction()
  const draft = useDraft(writing)
  const text = draft?.text ?? ''
  const problem = whyNot(writing, threads)
  const place = places.get(of)
  const replied = kind === 'reply' ? threads.find(({ id }) => id === of) : undefined
  const quote = kind === 'new' ? draft?.quote : replied?.body

  // 点了「评论」「回复」「修改」才放光标，别的时候不抢：人可能正在写正文。
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const area = input.current!
    area.focus()
    area.setSelectionRange(area.value.length, area.value.length)
  }, [writing])

  // 写了字的留着，下次接着写。
  const cancel = () => {
    if (kind === 'edit' || !text.trim()) dropDraft(writing)
    onCancel()
  }
  const canSend = text.trim() !== '' && !problem && !isPending
  const send = () => {
    if (!draft || !canSend) return
    onSend(draft.id)
    run(async () => {
      await post(scriptId, writing, draft)
      dropDraft(writing, draft)
    })
  }

  return (
    <form
      className="grid shrink-0 gap-2 border-b p-3 text-[13px]"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      {kind === 'new' ? (
        <PlaceTitle place={place} onOpen={() => onJump(of)} />
      ) : (
        <h3 className="px-1 font-medium">{replied ? `回复${replied.author.name}` : placeholder}</h3>
      )}
      {quote && quote !== knownQuote(place) && <Quote>{quote}</Quote>}
      <Textarea
        ref={input}
        rows={3}
        value={text}
        readOnly={isPending}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field-sizing-content max-h-60 min-h-18 resize-none text-[13px]"
        onChange={(event) => saveDraft(writing, { text: event.target.value })}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send()
          if (event.key === 'Escape') cancel()
        }}
      />
      {problem && (
        <p role="alert" className="px-1 leading-relaxed text-warning">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={cancel}>
          取消
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={!canSend}>
          {action}
        </Button>
      </div>
    </form>
  )
}
