import { Link } from 'wouter'
import { useStore } from 'zustand'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import type { Opened } from './editor/editor.ts'

/** 断线、只读、保存失败时，正文上面的一行提示。 */
export function Banner({ opened }: { opened: Opened }) {
  const { phase, online, upgrade, save } = useStore(opened.session.store)
  const message =
    upgrade === 'locked'
      ? '应用更新了，这个页面现在只能看。有没送到的内容请先复制，再刷新页面。'
      : phase === 'ready' && !online
        ? '和主机断开了，正在重连。写过的内容都还在，连上后会自动合并。'
        : save.state === 'refused'
          ? '这份剧本现在只能看，你刚写的内容没有存进主机。请先复制出来，再刷新页面。'
          : save.state === 'failed'
            ? `主机保存失败：${save.reason}。内容还在，主机正在重试，请先别关窗口。`
            : null
  if (!message) return null
  const needsReload = upgrade === 'locked' || (online && save.state === 'refused')
  return (
    <p role="alert" className="flex shrink-0 items-center gap-3 border-b bg-warning/15 px-4 py-2 text-[13px]">
      {message}
      {needsReload && (
        <Button size="sm" onClick={() => location.reload()}>
          刷新
        </Button>
      )}
    </p>
  )
}

/** 剧本被删除或读不出来时，盖住导航栏下面的整页。 */
export function Unavailable({ opened }: { opened: Opened }) {
  const phase = useStore(opened.session.store, (state) => state.phase)
  if (phase !== 'gone' && phase !== 'broken') return null
  return (
    <div className="absolute inset-0 z-30 bg-background">
      <Notice title={phase === 'gone' ? '这份剧本不在了' : '这份剧本读取失败'}>
        <p className="text-muted-foreground">
          {phase === 'gone' ? '可能刚被删到回收站，编辑可以在回收站里恢复它。' : '其他剧本不受影响，请告诉管理员。'}
        </p>
        <Button asChild variant="primary">
          <Link href="/">回到项目</Link>
        </Button>
      </Notice>
    </div>
  )
}
