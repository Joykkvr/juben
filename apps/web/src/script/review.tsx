import { api } from '@juben/contract'
import type { ScriptStatus } from '@juben/contract'
import { concernsOf } from '@juben/script'
import type { Outline } from '@juben/script'
import { useState } from 'react'
import { useStore } from 'zustand'
import { askConfirm } from '@/components/ask.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { call, useAction } from '@/lib/api.ts'
import { useSignedIn } from '@/lib/me.ts'
import type { Opened } from './editor/editor.ts'
import { writersOf } from './session.ts'

/** 开着剧本时状态变了，告诉每个窗口。 */
export const STATUS_NEWS: Record<ScriptStatus, string> = {
  draft: '剧本回到草稿了。',
  review: '剧本提交批准了，批准以前还能接着改。',
  approved: '剧本批准了，现在只能看和评论。',
}

export interface ReviewProps {
  scriptId: string
  opened: Opened
  outline: Outline
  /** 跳到正文里的那一块。 */
  onJump: (blockId: string) => void
}

/** 顶栏上的提交批准、撤回、批准、退回草稿，按状态和身份显示。用状态当 key：别人先改了状态，开着的确认就关掉。 */
export function Review({ scriptId, opened, outline, onJump }: ReviewProps) {
  const { phase, online, canEdit, status } = useStore(opened.session.store)
  const isAdmin = useSignedIn().user.role === 'admin'
  const { run, isPending } = useAction()
  const [isAsking, setIsAsking] = useState(false)
  const canAct = phase === 'ready' && online && !isPending
  const change = (route: typeof api.submitScript) => run(() => call(route, { params: { id: scriptId } }))

  if (status === 'approved') {
    if (!isAdmin) return null
    const reopen = async () => {
      const isSure = await askConfirm({
        title: '退回草稿？',
        description: '大家又可以接着改。批准时的内容还在「版本」里，随时能找回来。',
        action: '退回草稿',
      })
      if (isSure) change(api.reopenScript)
    }
    return (
      <Button size="sm" disabled={!canAct} onClick={reopen}>
        退回草稿
      </Button>
    )
  }
  if (!canEdit) return null
  const isDraft = status === 'draft'
  return (
    <>
      {isDraft ? (
        <Button size="sm" disabled={!canAct} onClick={() => setIsAsking(true)}>
          提交批准
        </Button>
      ) : (
        <Button size="sm" disabled={!canAct} onClick={() => change(api.withdrawScript)}>
          撤回
        </Button>
      )}
      {!isDraft && isAdmin && (
        <Button size="sm" variant="primary" disabled={!canAct} onClick={() => setIsAsking(true)}>
          批准
        </Button>
      )}
      {isAsking && (
        <Dialog
          open
          onClose={() => setIsAsking(false)}
          title={isDraft ? '提交批准？' : '批准这份剧本？'}
          description={
            isDraft
              ? '提交以后还能接着改，也能撤回。管理员批准后才锁定。'
              : '批准以后，所有人都只能看和评论，剧本名和目标时长也不能改。现在的内容会存成一个版本。要再改，先退回草稿。'
          }
        >
          <Reminders
            outline={outline}
            writers={writersOf(opened.session)}
            onJump={(blockId) => {
              setIsAsking(false)
              onJump(blockId)
            }}
          />
          <DialogActions>
            <Button onClick={() => setIsAsking(false)}>取消</Button>
            <Button
              variant="primary"
              disabled={!canAct}
              onClick={() => {
                setIsAsking(false)
                change(isDraft ? api.submitScript : api.approveScript)
              }}
            >
              {isDraft ? '提交批准' : '批准'}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  )
}

interface RemindersProps {
  outline: Outline
  writers: string[]
  onJump: (blockId: string) => void
}

/** 没写完的地方和正在写的人。只是提醒，不拦。 */
function Reminders({ outline, writers, onJump }: RemindersProps) {
  const concerns = concernsOf(outline)
  return (
    <div className="grid gap-3 text-[13px]">
      {concerns.length > 0 ? (
        <div className="grid gap-1">
          <p>有 {concerns.length} 处可能还没写完，点一下跳过去：</p>
          <ul className="-mx-2 max-h-64 overflow-auto">
            {concerns.map(({ id, name, problem }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onJump(id)}
                  className="flex w-full items-baseline gap-4 rounded-md px-2 py-1.5 text-left hover:bg-secondary"
                >
                  <span className="min-w-0 flex-1">{name}</span>
                  <span className="shrink-0 text-warning tabular-nums">{problem}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p>{outline.shotCount > 0 ? '每一镜都填好了，各格的时长也对得上。' : '这份剧本里还没有镜头。'}</p>
      )}
      {writers.length > 0 && <p className="text-warning">{writers.join('、')}正在写，最好先说一声。</p>}
    </div>
  )
}
