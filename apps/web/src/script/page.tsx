import { Comment01Icon } from '@hugeicons/core-free-icons'
import { RequestError } from '@juben/contract'
import { formatTotal } from '@juben/script'
import type { FieldKind, Outline } from '@juben/script'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSearchParams } from 'wouter'
import { useStore } from 'zustand'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { messageOf, queryClient } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { usePreferences } from '@/lib/preferences.ts'
import { Banner, Unavailable } from './banner.tsx'
import { Board, topCard } from './board.tsx'
import { dropReceived, startComment, useHasDraft } from './comments/drafts.ts'
import type { Writing } from './comments/drafts.ts'
import { CommentsPanel } from './comments/panel.tsx'
import { countOpen, threadsKey, useThreads } from './comments/threads.ts'
import { visibleKinds } from './editor/columns.ts'
import { point } from './editor/dom.ts'
import { ScriptEditor } from './editor/editor.ts'
import type { Opened, Selected } from './editor/editor.ts'
import { copyAction } from './export.ts'
import { ImagesDialog } from './images-dialog.tsx'
import { uploadImage } from './images.ts'
import { HistoryPanel } from './history/panel.tsx'
import { historyKey } from './history/history.ts'
import { leave } from './leave.ts'
import { PasteDialog } from './paste-dialog.tsx'
import { STATUS_NEWS } from './review.tsx'
import { isEditable, ScriptSession } from './session.ts'
import { TableHead } from './table-head.tsx'
import { BatchBar, BlockMenu, ColumnMenu, EditTools, SegmentTabs } from './tools.tsx'
import { TopBar, VIEWS } from './top-bar.tsx'
import type { Panel, TopBarProps, View } from './top-bar.tsx'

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
  const [panel, setPanel] = useState<Panel | null>(null)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [writing, setWriting] = useState<Writing | null>(null)
  const hasDraft = useHasDraft(writing)
  // 发出去了、不改了，草稿就没了，写评论的框跟着收起来。
  if (writing && !hasDraft) setWriting(null)

  useEffect(() => {
    const session = new ScriptSession(
      scriptId,
      { id, name, color },
      {
        // 断线可能是因为这台电脑被退出了，顺便核对一次身份。
        onDisconnect: () => void queryClient.invalidateQueries({ queryKey: ['me'] }),
        onState: () => void queryClient.invalidateQueries(),
        onComments: () => void queryClient.invalidateQueries({ queryKey: threadsKey(scriptId) }),
        onHistory: () => void queryClient.invalidateQueries({ queryKey: historyKey(scriptId) }),
        onStatus: (status) => toast(STATUS_NEWS[status], { id: 'status' }),
        onRestored: (by, unsent) => {
          const { title } = session.store.getState()
          if (!unsent) return toast(`${by}把剧本恢复到了旧版本。换掉的内容在「版本」里，随时能找回来。`)
          toast.warning(`断线的时候，${by}把《${title}》恢复到了旧版本。你断线时写的可能没留下来，请复制出来对一下。`, {
            action: copyAction(session, () => unsent),
            duration: Infinity,
            closeButton: true,
          })
        },
      },
    )
    const editor: ScriptEditor = new ScriptEditor(mount.current!, scroller.current!, session, {
      onOutline: setOutline,
      onPicked: setPicked,
      onBlocked: (names) => toast.warning(`${names.join('、')}正在写，先别动这里`, { id: 'blocked' }),
      openMenu: (blockId, anchor) => setMenu({ id: blockId, anchor }),
      openImages: setImagesOf,
      openComments: (quoted) => {
        setWriting(startComment(quoted))
        setPanel('comments')
      },
      onSelected: (next) =>
        setSelected((now) =>
          now?.left === next?.left && now?.top === next?.top && now?.quote === next?.quote ? now : next,
        ),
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

  const { data: threads } = useThreads(scriptId)
  const comments = useMemo(() => countOpen(threads ?? []), [threads])
  useEffect(() => opened?.editor.setComments(comments), [opened, comments])
  useEffect(() => dropReceived(threads ?? []), [threads])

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

  /** 从评论、提醒跳到正文里的那一块。故事板里没有说明文字，要换到剧本去看。 */
  const jumpTo = (blockId: string) => {
    if (view !== 'board') return opened!.editor.point(blockId)
    const card = document.querySelector<HTMLElement>(`[data-board] [data-id="${blockId}"]`)
    if (card) return point(card)
    show('script', blockId)
    requestAnimationFrame(() => opened!.editor.point(blockId))
  }

  const shot = outline.segments.flatMap(({ shots }) => shots).find((item) => item.id === imagesOf)

  return (
    <div className="relative flex h-full flex-col">
      {opened ? (
        <Chrome
          opened={opened}
          scriptId={scriptId}
          view={view}
          onView={show}
          panel={panel}
          onPanel={setPanel}
          commentCount={[...comments.values()].reduce((sum, count) => sum + count, 0)}
          outline={outline}
          onJump={jumpTo}
          kinds={kinds}
        />
      ) : (
        <div className="h-24 border-b bg-panel" />
      )}
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <div
            ref={scroller}
            data-scroller
            className={cn('relative h-full overflow-auto', view === 'board' && 'hidden')}
          >
            {view === 'table' && <TableHead kinds={kinds} />}
            <div ref={mount} />
            {selected && <SelectedButton selected={selected} onClick={() => opened!.editor.comment(selected)} />}
          </div>
          {view === 'board' && (
            <Board
              outline={outline}
              startAt={anchor}
              comments={comments}
              onOpen={(shotId) => show('table', shotId)}
              onComments={(blockId) => opened!.editor.commentOn(blockId)}
            />
          )}
          {opened && view === 'table' && <BatchBar opened={opened} outline={outline} picked={picked} />}
        </div>
        {opened && panel === 'comments' && (
          <CommentsPanel
            scriptId={scriptId}
            opened={opened}
            outline={outline}
            writing={writing}
            onWrite={setWriting}
            onJump={jumpTo}
            onClose={() => setPanel(null)}
          />
        )}
        {opened && panel === 'history' && (
          <HistoryPanel scriptId={scriptId} opened={opened} onClose={() => setPanel(null)} />
        )}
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

/** 选中文字后，在旁边出现的「评论」。 */
const SelectedButton = ({ selected: { left, top }, onClick }: { selected: Selected; onClick: () => void }) => (
  <Button
    size="sm"
    className="absolute z-5 mt-1 border bg-card shadow-float"
    style={{ left, top }}
    // 按下时别把选中的文字弄没了。
    onMouseDown={(event) => event.preventDefault()}
    onClick={onClick}
  >
    <Icon icon={Comment01Icon} />
    评论
  </Button>
)

function addImages(editor: ScriptEditor, shotId: string, files: File[]): void {
  if (files.length === 0) return
  const work = Promise.all(files.map(uploadImage)).then((ids) => {
    if (!editor.editor.isEditable) throw new RequestError('offline', '现在不能编辑，参考图没有放进去，请稍后再试')
    editor.actions.addImages(shotId, ids)
  })
  toast.promise(work, { loading: `正在上传 ${files.length} 张参考图…`, success: '参考图放好了', error: messageOf })
}

interface ChromeProps extends TopBarProps {
  kinds: readonly FieldKind[]
}

/** 正文上面的几行：顶栏、提示、格标签和工具。 */
function Chrome({ kinds, ...bar }: ChromeProps) {
  const { opened, view, outline } = bar
  const state = useStore(opened.session.store)
  const canEdit = isEditable(state)
  const open = (blockId: string) => {
    if (view === 'board')
      document.querySelector(`[data-board] [data-id="${blockId}"]`)?.scrollIntoView({ block: 'start' })
    else opened.editor.reveal(blockId)
  }
  return (
    <>
      <TopBar {...bar} />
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
