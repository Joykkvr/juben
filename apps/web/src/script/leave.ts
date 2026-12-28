import { exportMarkdown, readScriptDoc } from '@juben/script'
import type { JSONContent } from '@juben/script'
import { toast } from 'sonner'
import { queryClient } from '@/lib/api.ts'
import { copy } from './export.ts'
import type { ScriptSession, SessionState } from './session.ts'

/** 再也存不进去的原因。 */
function whyLost({ phase, save }: SessionState): string | null {
  if (queryClient.getQueryData(['me']) === null) return '这台电脑已经退出'
  if (phase === 'gone') return '剧本已经被删除'
  if (phase === 'broken') return '主机读不出这份剧本'
  return save.state === 'refused' ? '剧本现在只能看' : null
}

/**
 * 离开剧本页。刚写的内容还没存进主机硬盘时，连接留在后台，存好了再断开。
 * 不然断线时换个页面，没送到的内容就没了。
 */
export function leave(session: ScriptSession): void {
  session.hide()
  const { doc, provider, store } = session
  let notice: string | number | undefined
  const action = {
    label: '复制全文',
    onClick: (event: { preventDefault(): void }) => {
      // 点了以后提示不收起，没复制成还能再点。
      event.preventDefault()
      const { title, defaultTarget } = store.getState()
      copy(exportMarkdown({ title, defaultTarget, doc: readScriptDoc(doc).toJSON() as JSONContent }))
    },
  }
  const check = () => {
    const state = store.getState()
    const { title, online, save, unsaved } = state
    const lost = whyLost(state)
    if (unsaved && !lost) {
      // 平时一两秒就存好了，不用说。
      if (notice === undefined && (!online || save.state === 'failed'))
        notice = toast.loading(`《${title}》刚写的内容还没存好，存好之前先别关窗口`, { action })
      return
    }
    for (const stop of stops) stop()
    if (unsaved && provider.hasUnsyncedChanges) {
      const message = `《${title}》刚写的内容没有存进去：${lost}`
      toast.error(message, { id: notice, action, duration: Infinity, closeButton: true })
    } else if (notice !== undefined) {
      // 已经送到主机的，主机自己会存好，只是没法再告诉这边。
      if (unsaved) toast.dismiss(notice)
      else toast.success(`《${title}》刚写的内容存好了`, { id: notice, action: undefined })
    }
    session.destroy()
  }
  const stops = [store.subscribe(check), queryClient.getQueryCache().subscribe(check)]
  check()
}
