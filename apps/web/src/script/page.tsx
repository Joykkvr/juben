import { RequestError } from '@juben/contract'
import { FIELD_KINDS, formatTotal, KIND_LABELS } from '@juben/script'
import type { FieldKind, Outline } from '@juben/script'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link, useSearchParams } from 'wouter'
import { useStore } from 'zustand'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { messageOf, queryClient } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { usePreferences } from '@/lib/preferences.ts'
import { Board, topCard } from './board.tsx'
import { columnsOf, visibleKinds } from './editor/columns.ts'
import { insertImported } from './editor/commands.ts'
import { ScriptEditor } from './editor/editor.ts'
import type { Opened } from './editor/editor.ts'
import { pastePlain } from './editor/paste.ts'
import { ImagesDialog } from './images-dialog.tsx'
import { uploadImage } from './images.ts'
import { leave } from './leave.ts'
import { isEditable, ScriptSession } from './session.ts'
import { BatchBar, BlockMenu, ColumnMenu, EditTools, SegmentTabs } from './tools.tsx'
import { TopBar, VIEWS } from './top-bar.tsx'
import type { View } from './top-bar.tsx'

const EMPTY: Outline = { segments: [], segmentCount: 0, shotCount: 0, totalTenths: 0 }

export function ScriptPage({ scriptId }: { scriptId: string }) {
  const { id, name, color } = useSignedIn().user
  const mount = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [outline, setOutline] = useState(EMPTY)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const [imagesOf, setImagesOf] = useState<string | null>(null)
  const [pasted, setPasted] = useState<string | null>(null)

  useEffect(() => {
    // 断线可能是因为这台电脑被退出了，顺便核对一次身份。
    const session = new ScriptSession(scriptId, { id, name, color }, () =>
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    )
    const editor: ScriptEditor = new ScriptEditor(mount.current!, scroller.current!, session, {
      onOutline: setOutline,
      onPicked: setPicked,
      onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
      openMenu: (blockId, anchor) => setMenu({ id: blockId, anchor }),
      openImages: setImagesOf,
      askShots: setPasted,
      addImages: (shotId, files) => addImages(editor, shotId, files),
    })
    setOpened({ session, editor })
    return () => {
      setOpened(null)
      editor.destroy()
      leave(session)
    }
  }, [scriptId, id, name, color])

  const [params, setParams] = useSearchParams()
  const view = (params.get('view') ?? 'script') in VIEWS ? ((params.get('view') ?? 'script') as View) : 'script'
  const columns = usePreferences((state) => state.columns)
  const hasDialogue = outline.segments.some(({ shots }) => shots.some(({ texts }) => texts.dialogue.length > 0))
  const kinds = useMemo(() => visibleKinds(columns, hasDialogue), [columns, hasDialogue])

  // 换视图时停在同一镜。
  const [anchor, setAnchor] = useState<string | null>(null)
  const show = (next: View, at: string | null = view === 'board' ? topCard() : opened!.editor.visibleBlock()) => {
    setAnchor(at)
    setParams({ view: next }, { replace: true })
  }
  useLayoutEffect(() => {
    if (opened && view !== 'board') opened.editor.setLayout(view, kinds)
  }, [opened, view, kinds])
  useLayoutEffect(() => {
    if (opened && anchor && view !== 'board') opened.editor.reveal(anchor)
  }, [opened, view, anchor])

  const shot = outline.segments.flatMap(({ shots }) => shots).find((item) => item.id === imagesOf)

  return (
    <div className="relative flex h-full flex-col">
      {opened ? (
        <Chrome opened={opened} scriptId={scriptId} view={view} outline={outline} kinds={kinds} onView={show} />
      ) : (
        <div className="h-24 border-b bg-panel" />
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} className={cn('h-full overflow-auto', view === 'board' && 'hidden')}>
          {view === 'table' && <TableHead kinds={kinds} />}
          <div ref={mount} />
        </div>
        {view === 'board' && <Board outline={outline} startAt={anchor} onOpen={(shotId) => show('table', shotId)} />}
        {opened && view === 'table' && <BatchBar opened={opened} outline={outline} picked={picked} />}
      </div>
      <footer className="flex h-8 shrink-0 items-center border-t bg-panel px-4 text-[13px] text-muted-foreground tabular-nums">
        {outline.segmentCount} 格 · {outline.shotCount} 镜 · 共 {formatTotal(outline.totalTenths)} 秒
      </footer>
      {opened && menu && (
        <BlockMenu
          opened={opened}
          outline={outline}
          id={menu.id}
          anchor={menu.anchor}
          onImages={() => setImagesOf(menu.id)}
          onClose={() => setMenu(null)}
        />
      )}
      {opened && shot && (
        <ImagesDialog
          opened={opened}
          shot={shot}
          onAdd={(files) => addImages(opened.editor, shot.id, files)}
          onClose={() => setImagesOf(null)}
        />
      )}
      {opened && pasted !== null && <PasteDialog opened={opened} text={pasted} onClose={() => setPasted(null)} />}
      {opened && <Unavailable opened={opened} />}
    </div>
  )
}

function addImages(editor: ScriptEditor, shotId: string, files: File[]): void {
  if (files.length === 0) return
  const work = Promise.all(files.map(uploadImage)).then((ids) => {
    if (!editor.editor.isEditable) throw new RequestError('offline', '现在不能编辑，参考图没有放进去，请稍后再试')
    editor.actions.addImages(shotId, ids)
  })
  toast.promise(work, { loading: `正在上传 ${files.length} 张参考图…`, success: '参考图放好了', error: messageOf })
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
  view: View
  outline: Outline
  kinds: readonly FieldKind[]
  onView: (view: View, at?: string | null) => void
}

/** 正文上面的几行：顶栏、提示、格标签和工具。 */
function Chrome({ opened, scriptId, view, outline, kinds, onView }: ChromeProps) {
  const state = useStore(opened.session.store)
  const canEdit = isEditable(state)
  const open = (blockId: string) => {
    if (view === 'board')
      document.querySelector(`[data-board] [data-id="${blockId}"]`)?.scrollIntoView({ block: 'start' })
    else opened.editor.reveal(blockId)
  }
  return (
    <>
      <TopBar scriptId={scriptId} opened={opened} view={view} onView={onView} />
      <Banner opened={opened} />
      <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
        <SegmentTabs outline={outline} onOpen={open} />
        {view === 'table' && <ColumnMenu kinds={kinds} />}
        {canEdit && view !== 'board' && <EditTools opened={opened} />}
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

const HEADS = [
  ['no', '镜'],
  ['image', '参考图'],
  ['size', '景别'],
  ['seconds', '时长'],
] as const

function TableHead({ kinds }: { kinds: readonly FieldKind[] }) {
  const heads = [
    ...HEADS,
    ...FIELD_KINDS.filter((kind) => kinds.includes(kind)).map((kind) => [kind, KIND_LABELS[kind]] as const),
  ]
  return (
    <div
      className="sticky top-0 z-10 grid h-9 min-w-[860px] items-center border-b bg-panel text-[13px] text-muted-foreground"
      style={{ gridTemplateColumns: columnsOf(kinds) }}
    >
      {heads.map(([column, label]) => (
        <span
          key={column}
          style={{ gridColumn: column }}
          className={column === 'no' || column === 'image' ? 'text-center' : 'px-2.5'}
        >
          {label}
        </span>
      ))}
    </div>
  )
}

function PasteDialog({ opened, text, onClose }: { opened: Opened; text: string; onClose: () => void }) {
  const { view } = opened.editor.editor
  const paste = (work: () => void) => () => {
    onClose()
    if (view.editable) work()
    view.focus()
  }
  return (
    <Dialog open onClose={onClose} title="粘贴的文字里有镜头标记" description="按镜头导入会认出格、镜、时长和景别。">
      <DialogActions>
        <Button onClick={paste(() => pastePlain(view, text))}>按普通文字粘贴</Button>
        <Button
          variant="primary"
          onClick={paste(() =>
            view.dispatch(insertImported(view.state, text, opened.session.store.getState().defaultTarget)),
          )}
        >
          按镜头导入
        </Button>
      </DialogActions>
    </Dialog>
  )
}
