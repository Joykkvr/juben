import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Textarea } from '@/components/ui/input.tsx'
import { useAction } from '@/lib/api.ts'
import { dropDraft, saveDraft, useDrafts } from './drafts.ts'

interface ComposerProps {
  /** 草稿按它存，见 drafts.ts。 */
  draft: string
  placeholder: string
  action: string
  onSend: (body: string) => Promise<unknown>
  onClose: () => void
}

/** 写评论、回复、修改共用的输入框。一出现就能打字。 */
export function Composer({ draft, placeholder, action, onSend, onClose }: ComposerProps) {
  const text = useDrafts((drafts) => drafts[draft] ?? '')
  const { run, isPending } = useAction()
  const input = useRef<HTMLTextAreaElement>(null)
  const isBlank = text.trim() === ''

  useEffect(() => {
    const area = input.current!
    area.focus()
    area.setSelectionRange(area.value.length, area.value.length)
  }, [])

  const send = () => {
    if (isBlank || isPending) return
    run(async () => {
      await onSend(text)
      dropDraft(draft)
      onClose()
    })
  }

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <Textarea
        ref={input}
        rows={3}
        value={text}
        readOnly={isPending}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field-sizing-content max-h-60 min-h-18 resize-none text-[13px]"
        onChange={(event) => saveDraft(draft, event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send()
          if (event.key === 'Escape') onClose()
        }}
      />
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={onClose}>
          取消
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={isBlank || isPending}>
          {action}
        </Button>
      </div>
    </form>
  )
}
