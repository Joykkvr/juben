import { QuillWrite01Icon } from '@hugeicons/core-free-icons'
import { api, DEFAULT_SEGMENTS, MAX_NOTE_LENGTH } from '@juben/contract'
import type { AiState } from '@juben/contract'
import { isWritten } from '@juben/script'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Link, useLocation } from 'wouter'
import { create, useStore } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { ModelOptions } from '@/components/model-options.tsx'
import { SegmentOptions } from '@/components/segment-options.tsx'
import { Button, WideOnly } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Field, Select, Textarea } from '@/components/ui/input.tsx'
import { useAi, useModelChoices } from '@/lib/ai.ts'
import { call, useAction } from '@/lib/api.ts'
import { formatMoment } from '@/lib/format.ts'
import { ADD_PROVIDER_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import type { Opened } from './editor/editor.ts'
import { isEditable } from './session.ts'

const NAME = 'AI 写分镜'

/** 要写成什么样。 */
interface Request {
  segments: number
  /** 只有一个模型时不用选，不填。 */
  model?: string
  note: string
}

/** 剧本那一栏里的「AI 写分镜」。没填接口时只有管理员看得到，点了去填。 */
export function StoryboardButton({ scriptId, opened }: { scriptId: string; opened: Opened }) {
  const { role } = useSignedIn().user
  const state = useStore(opened.session.store)
  const { data } = useAi()
  const [isAsking, setIsAsking] = useState(false)
  // 没写成时再点一次，上次填的还在。
  const [request, setRequest] = useState<Request>({ segments: DEFAULT_SEGMENTS, note: '' })
  // 开着弹窗时剧本批准了，就关掉，不然退回草稿时它会自己冒出来。
  if (isAsking && !state.canEdit) setIsAsking(false)
  if (!data || !state.canEdit) return null

  const face = (
    <>
      <Icon icon={QuillWrite01Icon} />
      <WideOnly>{NAME}</WideOnly>
    </>
  )
  if (!data.isReady) {
    return (
      role === 'admin' && (
        <Button asChild size="sm">
          <Link href={ADD_PROVIDER_HREF} aria-label={NAME} title="先加一家文字 AI 供应商">
            {face}
          </Link>
        </Button>
      )
    )
  }
  return (
    <>
      <Button
        size="sm"
        aria-label={NAME}
        title={NAME}
        disabled={!isEditable(state) || state.ai?.state === 'writing'}
        onClick={() => setIsAsking(true)}
      >
        {face}
      </Button>
      {isAsking && (
        <StoryboardDialog
          scriptId={scriptId}
          opened={opened}
          initial={request}
          onStart={setRequest}
          onClose={() => setIsAsking(false)}
        />
      )}
    </>
  )
}

interface StoryboardDialogProps {
  scriptId: string
  opened: Opened
  initial: Request
  onStart: (request: Request) => void
  onClose: () => void
}

function StoryboardDialog({ scriptId, opened, initial, onStart, onClose }: StoryboardDialogProps) {
  const defaultTarget = useStore(opened.session.store, (state) => state.defaultTarget)
  const isAgain = isWritten(opened.editor.editor.state.doc)
  const models = useModelChoices()
  const form = useForm({ defaultValues: initial })
  const { run, isPending } = useAction()
  const [, navigate] = useLocation()
  const start = form.handleSubmit((body) => {
    onStart(body)
    run(async () => {
      const { id } = await call(api.writeStoryboard, { params: { id: scriptId }, body })
      onClose()
      if (id !== scriptId) navigate(`/scripts/${id}`)
    })
  })
  return (
    <Dialog
      // 已经送出去了，关掉弹窗也不算取消。
      onClose={() => !isPending && onClose()}
      title={NAME}
      description={
        <>
          照着第一格前面的小故事，写分镜、台词和发布文案。
          {isAgain ? '这份已经写过了，所以会另建一份来写，原来的不变。' : '写在小故事后面，你写过的字都不动。'}
          一般要两三分钟，可以接着写别的，关掉页面也会写完。
        </>
      }
    >
      <form className="grid gap-4" onSubmit={start}>
        <Field label="写几格">
          {(props) => (
            <Select {...props} {...form.register('segments', { valueAsNumber: true })}>
              <SegmentOptions target={defaultTarget} />
            </Select>
          )}
        </Field>
        {models.length > 0 && (
          <Field label="用哪个模型">
            {(props) => (
              <Select {...props} {...form.register('model')}>
                <ModelOptions models={models} />
              </Select>
            )}
          </Field>
        )}
        <Field label="还有什么要求（可以不填）">
          {(props) => (
            <Textarea
              {...props}
              {...form.register('note')}
              rows={3}
              maxLength={MAX_NOTE_LENGTH}
              placeholder="例如：要下雪"
            />
          )}
        </Field>
        <DialogActions>
          <Button disabled={isPending} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={isPending}>
            开始写
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

/** 点过「知道了」的那几次。去别的页面再回来、刷新，都不再提。 */
const useSeen = create(
  persist<{ seen: string[] }>(() => ({ seen: [] }), {
    name: 'juben:ai-seen',
    storage: createJSONStorage(() => sessionStorage),
  }),
)

interface AiNoticeProps {
  opened: Opened
  /** 跳到正文里的那一块。 */
  onJump: (blockId: string) => void
}

/** 正文上面的一行：AI 正在写，或者没写成。没写成的，主机不告诉只能看的人；批准以后谁都不能写，但还要看得到。 */
export function AiNotice({ opened, onJump }: AiNoticeProps) {
  const { ai, online } = useStore(opened.session.store)
  const { seen } = useSeen()
  useWrittenNews(ai, opened, onJump)
  if (ai?.state === 'writing' && online) {
    return (
      <p role="status" className="shrink-0 border-b bg-panel px-4 py-2 text-[13px]">
        AI 正在写分镜和发布文案，是{ai.by}点的，一般要两三分钟。可以接着写别的。
      </p>
    )
  }
  if (ai?.state !== 'failed' || seen.includes(ai.at)) return null
  return (
    <p role="alert" className="flex shrink-0 items-center gap-3 border-b bg-warning/15 px-4 py-2 text-[13px]">
      <span className="min-w-0 wrap-anywhere">
        {formatMoment(ai.at)} AI 没有写成。{ai.reason}
      </span>
      <Button size="sm" onClick={() => useSeen.setState({ seen: [...seen, ai.at] })}>
        知道了
      </Button>
    </p>
  )
}

/** 开着的时候写好了，弹一句，点了跳到 AI 写的第一格。断线时写好的不说：分不清是写好了，还是主机重启过。 */
function useWrittenNews(ai: AiState | null, opened: Opened, onJump: (blockId: string) => void): void {
  const jump = useRef(onJump)
  useEffect(() => {
    jump.current = onJump
  })
  useEffect(() => {
    if (ai?.state !== 'writing') return
    return () => {
      const { ai: now } = opened.session.store.getState()
      if (now?.state !== 'idle' || !now.first) return
      const { first } = now
      // 正在拼拼音时，要等拼完才收得到 AI 写的。点这个按钮也算拼完，过一下就有了。
      const show = () => setTimeout(() => jump.current(first), opened.session.provider.isPaused ? 100 : 0)
      toast.success('AI 写好了', { id: 'written', duration: 15_000, action: { label: '去看看', onClick: show } })
    }
  }, [ai, opened])
  // 离开了这份剧本，就跳不过去了。
  useEffect(() => () => void toast.dismiss('written'), [])
}
