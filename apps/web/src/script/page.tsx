import { formatTotal } from '@juben/script'
import type { Outline } from '@juben/script'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { useStore } from 'zustand'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import { queryClient } from '@/lib/api.ts'
import { useSignedIn } from '@/lib/me.ts'
import { ScriptEditor } from './editor/editor.ts'
import type { Opened } from './editor/editor.ts'
import { isEditable, ScriptSession } from './session.ts'
import { BlockMenu, EditTools, SegmentTabs } from './tools.tsx'
import { TopBar } from './top-bar.tsx'

const EMPTY: Outline = { segments: [], segmentCount: 0, shotCount: 0, totalTenths: 0 }

export function ScriptPage({ scriptId }: { scriptId: string }) {
  const { id, name, color } = useSignedIn().user
  const mount = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [outline, setOutline] = useState(EMPTY)
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)

  useEffect(() => {
    // 断线可能是因为这台电脑被退出了，顺便核对一次身份。
    const session = new ScriptSession(scriptId, { id, name, color }, () =>
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    )
    const editor = new ScriptEditor(mount.current!, session, {
      onOutline: setOutline,
      onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
      openMenu: (blockId, anchor) => setMenu({ id: blockId, anchor }),
    })
    setOpened({ session, editor })
    return () => {
      setOpened(null)
      editor.destroy()
      session.destroy()
    }
  }, [scriptId, id, name, color])

  return (
    <div className="relative flex h-full flex-col">
      {opened ? (
        <Chrome opened={opened} scriptId={scriptId} outline={outline} />
      ) : (
        <div className="h-24 border-b bg-panel" />
      )}
      <div ref={mount} className="min-h-0 flex-1 overflow-auto" />
      <footer className="flex h-8 shrink-0 items-center border-t bg-panel px-4 text-[13px] text-muted-foreground tabular-nums">
        {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
      </footer>
      {opened && menu && (
        <BlockMenu opened={opened} outline={outline} id={menu.id} anchor={menu.anchor} onClose={() => setMenu(null)} />
      )}
      {opened && <Unavailable opened={opened} />}
    </div>
  )
}

/** 剧本被删除或读不出来时，盖住整个页面。 */
function Unavailable({ opened }: { opened: Opened }) {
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

interface ChromeProps {
  opened: Opened
  scriptId: string
  outline: Outline
}

/** 正文上面的几行：顶栏、提示、格标签和工具。 */
function Chrome({ opened, scriptId, outline }: ChromeProps) {
  const state = useStore(opened.session.store)
  const canEdit = isEditable(state)
  return (
    <>
      <TopBar scriptId={scriptId} opened={opened} />
      <Banner opened={opened} />
      <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
        <SegmentTabs outline={outline} onOpen={(blockId) => opened.editor.reveal(blockId)} />
        {canEdit && <EditTools opened={opened} />}
        {state.phase === 'ready' && !state.canEdit && <span className="text-[13px] text-muted-foreground">只读</span>}
      </div>
    </>
  )
}

function Banner({ opened }: { opened: Opened }) {
  const { phase, online, upgrade, save } = useStore(opened.session.store)
  const message =
    upgrade === 'locked'
      ? '应用升级了，这个页面现在只能看。有没送到的内容请先复制，再刷新页面。'
      : phase === 'ready' && !online
        ? '和主机断开了，正在重连。写过的内容都还在，连上后会自动合并。'
        : save.state === 'failed'
          ? `主机保存失败：${save.reason}。内容还在，主机正在重试，请先别关窗口。`
          : null
  if (!message) return null
  return (
    <p role="alert" className="flex shrink-0 items-center gap-3 border-b bg-warning/15 px-4 py-2 text-[13px]">
      {message}
      {upgrade === 'locked' && (
        <Button size="sm" onClick={() => location.reload()}>
          刷新
        </Button>
      )}
    </p>
  )
}
