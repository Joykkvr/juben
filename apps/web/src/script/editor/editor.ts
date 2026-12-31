import type { Person } from '@juben/contract'
import { CONTENT_FIELD, createExtensions, Segment, Shot } from '@juben/script'
import type { FieldKind, Outline } from '@juben/script'
import { Editor, Extension, isMacOS } from '@tiptap/core'
import { Collaboration } from '@tiptap/extension-collaboration'
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
import { Selection } from '@tiptap/pm/state'
import type { Command } from '@tiptap/pm/state'
import type { Transaction as SharedChange } from 'yjs'
import { isEditable } from '../session.ts'
import type { ScriptSession } from '../session.ts'
import { Actions } from './actions.ts'
import { blockIdAt, blocksOf, blocksPlugin, changeBlocks, findBlock } from './blocks.ts'
import * as commands from './commands.ts'
import type { Layout } from './commands.ts'
import { columnsOf, tableWidth } from './columns.ts'
import { point } from './dom.ts'
import { startDrag } from './drag.ts'
import { idsPlugin, isFromCollab, otherDeletesPlugin, writersPlugin } from './guards.ts'
import { kindLabelRule, shotMarkerRule } from './input-rules.ts'
import { dropImage, pastePlugin } from './paste.ts'
import type { PasteUi } from './paste.ts'
import { quoteIn, quoteMarksPlugin, selectedQuote } from './quotes.ts'
import type { Quoted } from './quotes.ts'
import { followUndoKeys } from './undo-keys.ts'
import type { Direction } from './undo-keys.ts'
import { SegmentView, ShotView, tabToCell, writingTarget } from './views.ts'
import type { BlockUi } from './views.ts'
import { WritingMarks } from './writing.ts'

export interface EditorUi extends PasteUi, Pick<BlockUi, 'openMenu' | 'openImages'> {
  /** 别人正在写，操作被拦下。 */
  onBlocked(names: string[]): void
  onOutline(outline: Outline): void
  onPicked(picked: ReadonlySet<string>): void
  /** 选中了一段文字，在它旁边放「评论」按钮；没有选中时是 null。 */
  onSelected(selected: Selected | null): void
  openComments(target: Quoted): void
}

/** 选中的文字，和选区末尾在滚动区域里的位置。 */
export interface Selected extends Quoted {
  left: number
  top: number
}

/** 分镜表的表头一直盖在最上面，高 36 像素。 */
const TABLE_HEAD_HEIGHT = 36

/** 「评论」按钮大约这么宽，选到最右边时往左让，别伸到外面去。 */
const SELECTED_BUTTON_WIDTH = 92

/** 编辑器自带的这些删除键，在一段文字的开头和末尾会把两类文字并到一起，都换成自己的。 */
const DELETE_BACKWARD = ['Backspace', 'Mod-Backspace', 'Shift-Backspace', ...onMac('Alt-Backspace', 'Ctrl-h')]
const DELETE_FORWARD = ['Delete', 'Mod-Delete', ...onMac('Alt-Delete', 'Alt-d', 'Ctrl-d', 'Ctrl-Alt-Backspace')]
/** 变成正文、标题、代码块、列表、引用。镜和格里用不上，用了会把「镜头」变成「画面」，把格变成标题。 */
const CHANGE_BLOCK = [
  ...['0', '1', '2', '3', '4', 'c'].map((key) => `Mod-Alt-${key}`),
  ...['7', '8', 'b'].map((key) => `Mod-Shift-${key}`),
]

function onMac(...keys: string[]): string[] {
  return isMacOS() ? keys : []
}

const bind = (keys: string[], run: () => boolean) => Object.fromEntries(keys.map((key) => [key, run]))

/** 剧本编辑器。剧本视图和分镜表是同一个编辑器，只换排版。 */
export class ScriptEditor {
  readonly editor: Editor
  readonly actions: Actions
  private readonly session: ScriptSession
  private readonly scroller: HTMLElement
  private readonly ui: EditorUi
  private readonly writing: WritingMarks
  private readonly cleanups: (() => void)[] = []
  private layout: Layout = 'script'
  private kinds: readonly FieldKind[] = []
  private pointerDown = false
  private lastPicked: string | null = null
  private measuring = 0

  constructor(mount: HTMLElement, scroller: HTMLElement, session: ScriptSession, ui: EditorUi) {
    this.session = session
    this.scroller = scroller
    this.ui = ui
    this.writing = new WritingMarks((ids) => session.setPresence('writing', ids))
    const blockUi: BlockUi = {
      openMenu: (id, anchor) => ui.openMenu(id, anchor),
      openImages: (id, anchor) => ui.openImages(id, anchor),
      openComments: (id) => this.commentOn(id),
      visibleKinds: () => this.kinds,
      pick: (id, picked, range) => this.pick(id, picked, range),
      startDrag: (id, event) => this.drag(id, event),
      addShotAfter: (id) => this.actions.addShotAfter(id),
    }
    this.editor = new Editor({
      element: mount,
      editable: false,
      injectCSS: false,
      editorProps: {
        attributes: { class: 'script-editor', spellcheck: 'false', 'aria-label': '剧本正文' },
        // 分镜表的表头盖在上面，打字时光标不能滚到它下面去。
        scrollThreshold: { top: 48, bottom: 24, left: 0, right: 0 },
        scrollMargin: { top: 72, bottom: 48, left: 0, right: 0 },
      },
      extensions: [
        ...createExtensions({
          shot: Shot.extend({
            addNodeView:
              () =>
              ({ node, decorations, view, getPos }) =>
                new ShotView(node, decorations, view, getPos, blockUi),
          }),
          segment: Segment.extend({
            addNodeView:
              () =>
              ({ node, decorations, view, getPos }) =>
                new SegmentView(node, decorations, view, getPos, blockUi),
          }),
        }),
        Collaboration.configure({
          document: session.doc,
          field: CONTENT_FIELD,
          yUndoOptions: { undoManager: session.undo },
        }),
        CollaborationCaret.configure({ provider: session.provider, user: session.me }),
        this.behaviour(),
      ],
    })
    this.actions = new Actions(this.editor.view, session, (names) => ui.onBlocked(names))

    this.editor.on('transaction', ({ transaction, editor }) => {
      if (transaction.docChanged && !isFromCollab(transaction)) {
        const id = writingTarget(transaction) ?? blockIdAt(editor.state.selection.$head)
        if (id) this.writing.mark(id)
      }
      if (transaction.docChanged) {
        ui.onOutline(blocksOf(editor.state).outline)
        this.measureSoon()
      }
      this.syncActive()
      this.syncSelected()
    })
    this.syncSession()
    this.cleanups.push(session.store.subscribe(() => this.syncSession()))
    this.followPointer()
    this.followSelection()
    this.followInputMethod()
    this.followRemovals()
    this.cleanups.push(followUndoKeys(this.editor.view.dom, (direction) => this.step(direction)))
    // 赶在编辑器自己处理之前，否则它会把图片当成文字来粘贴。
    this.editor.view.dom.addEventListener('drop', (event) => dropImage(this.editor.view, event, ui), { capture: true })
    const resize = new ResizeObserver(() => {
      this.measureSoon()
      this.syncSelected()
    })
    resize.observe(mount)
    this.cleanups.push(() => resize.disconnect())
  }

  private behaviour(): Extension {
    const run = (command: Command) => () => command(this.editor.state, this.editor.view.dispatch, this.editor.view)
    const tab = (direction: 1 | -1) => () => tabToCell(this.editor.view, this.kinds, direction)
    const shift = (direction: 1 | -1) => () => {
      const shot = commands.shotAround(this.editor.state.selection.$head)
      if (shot) this.actions.shift(String(shot.attrs.id), direction)
      return shot !== null
    }
    const layout = () => this.layout
    const backspace = () => run(commands.backspace(this.layout))()
    return Extension.create({
      name: 'juben',
      priority: 1000,
      addKeyboardShortcuts: () => ({
        Enter: run(commands.enter),
        'Shift-Enter': run(commands.splitField),
        'Mod-Enter': run(commands.nextShot),
        ...bind(DELETE_BACKWARD, backspace),
        ...bind(DELETE_FORWARD, run(commands.forwardDelete)),
        ...bind(CHANGE_BLOCK, () => commands.touchesShots(this.editor.state)),
        Tab: tab(1),
        'Shift-Tab': tab(-1),
        'Alt-ArrowUp': shift(-1),
        'Alt-ArrowDown': shift(1),
      }),
      addInputRules: () => [shotMarkerRule(), kindLabelRule(layout)],
      addProseMirrorPlugins: () => [
        blocksPlugin(),
        idsPlugin(),
        writersPlugin((names) => this.ui.onBlocked(names)),
        pastePlugin(this.ui),
        otherDeletesPlugin(backspace, run(commands.forwardDelete)),
        quoteMarksPlugin((id) => this.commentOn(id)),
      ],
    })
  }

  /** 撤销或重做一步。只能看的时候、拼音还没选成字的时候不动，返回 false。 */
  step(direction: Direction): boolean {
    if (!this.editor.isEditable || this.editor.view.composing) return false
    this.session.undo[direction]()
    return true
  }

  /** 能不能写、默认目标时长、谁在写，都跟着会话走。 */
  private syncSession(): void {
    const state = this.session.store.getState()
    // 拼音还没选成字、秒数还没填完时先不锁。锁住后编辑器收不到「选完了」，会一直当作还在拼；秒数也写不进去。
    const isMidway = this.editor.view.composing || document.activeElement?.matches('.seconds-input')
    const editable = isEditable(state) || (this.editor.isEditable && isMidway === true)
    if (this.editor.isEditable !== editable) this.editor.setEditable(editable, false)
    const blocks = blocksOf(this.editor.state)
    if (blocks.defaultTarget !== state.defaultTarget) {
      this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { defaultTarget: state.defaultTarget }))
      this.ui.onOutline(blocksOf(this.editor.state).outline)
    }
    const writers = new Map<string, Person>()
    for (const { user, writing } of state.others) {
      // 同一个人开了两个窗口时，不拦自己。
      if (user.id !== this.session.me.id) for (const id of writing) writers.set(id, user)
    }
    if (!sameWriters(writers, blocks.writers)) {
      this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { writers }))
    }
  }

  /** 鼠标按着时先不展开和收起：排版一动，正在点的位置就变了，会误选一大段。 */
  private followPointer(): void {
    const down = () => (this.pointerDown = true)
    const up = () => {
      this.pointerDown = false
      this.syncActive()
      this.syncSelected()
    }
    this.editor.view.dom.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    this.cleanups.push(() => window.removeEventListener('pointerup', up))
  }

  /** 只读时编辑器拿不到焦点，也不一定有新的事务，所以跟着浏览器的选区走。 */
  private followSelection(): void {
    const follow = () => this.syncSelected()
    document.addEventListener('selectionchange', follow)
    this.cleanups.push(() => document.removeEventListener('selectionchange', follow))
  }

  /** 选中的文字变了就告诉页面。按着鼠标时还没选完，先不说。 */
  private syncSelected(): void {
    if (this.pointerDown || this.editor.isDestroyed) return
    const { view, state } = this.editor
    const { type, anchorNode, focusNode } = getSelection()!
    const isInside = type === 'Range' && view.dom.contains(anchorNode) && view.dom.contains(focusNode)
    const quoted = isInside ? selectedQuote(state) : null
    if (!quoted) return this.ui.onSelected(null)
    const { right, bottom } = view.coordsAtPos(state.selection.to, -1)
    const { left, top } = this.scroller.getBoundingClientRect()
    const { clientWidth, scrollLeft, scrollTop } = this.scroller
    this.ui.onSelected({
      ...quoted,
      left: Math.min(right - left, clientWidth - SELECTED_BUTTON_WIDTH) + scrollLeft,
      top: bottom - top + scrollTop,
    })
  }

  /** 拼音选成字之前，先不合并别人的改动；拼的时候算同一步撤销。填完秒数时，看看是不是该锁了。 */
  private followInputMethod(): void {
    const { view } = this.editor
    const { provider, undo } = this.session
    view.dom.addEventListener('focusout', () => this.syncSession())
    view.dom.addEventListener('compositionstart', () => {
      provider.pause()
      undo.compose(true)
    })
    view.dom.addEventListener('compositionend', () => {
      // 选字之后，编辑器还要 20 毫秒才收完尾。这期间又开始拼下一个词，就继续等。
      setTimeout(() => {
        if (view.composing || this.editor.isDestroyed) return
        undo.compose(false)
        provider.resume()
        this.syncSession()
      }, 30)
    })
  }

  /**
   * 光标所在的那一块被别人删掉、换掉以后，编辑器会把光标挪到旁边。
   * 这时让它失去焦点，不然接着打的字就进了别的镜头。
   */
  private followRemovals(): void {
    const { doc } = this.session
    const { view } = this.editor
    const current = () => blockIdAt(view.state.selection.$head)
    let before: string | null = null
    const remember = ({ local }: SharedChange) => {
      if (!local) before = current()
    }
    const check = ({ local }: SharedChange) => {
      if (local || before === null || before === current() || !view.hasFocus()) return
      view.dom.blur()
      // 选区还留在正文里的话，输入法照样会往那里写。
      getSelection()!.removeAllRanges()
    }
    doc.on('beforeTransaction', remember)
    doc.on('afterTransaction', check)
    this.cleanups.push(() => {
      doc.off('beforeTransaction', remember)
      doc.off('afterTransaction', check)
    })
  }

  private syncActive(): void {
    if (this.pointerDown || this.editor.isDestroyed) return
    const { state, view } = this.editor
    const { $head } = state.selection
    const shot = commands.shotAround($head)
    const activeId = shot ? String(shot.attrs.id) : null
    if (activeId === blocksOf(state).activeId) return
    const top = () => (shot ? (view.nodeDOM($head.before(1)) as HTMLElement).getBoundingClientRect().top : 0)
    const before = top()
    view.dispatch(changeBlocks(state.tr, { activeId }))
    // 上面的镜收起时下面会往上跳，滚回来，让正在写的这一镜停在原处。
    if (this.layout === 'table') this.scroller.scrollTop += top() - before
    this.measureSoon()
  }

  private drag(id: string, event: PointerEvent): void {
    const { picked } = blocksOf(this.editor.state)
    const ids = picked.has(id) ? picked : [id]
    startDrag(this.editor.view, this.scroller, event, (index) =>
      this.actions.moveTo(this.actions.indexesOf(ids), index),
    )
  }

  /** 按住 Shift 勾选时，把上一次勾选到这一镜之间的都勾上。 */
  private pick(id: string, isPicked: boolean, range: boolean): void {
    const { outline, picked } = blocksOf(this.editor.state)
    const order = outline.segments.flatMap(({ shots }) => shots.map((shot) => shot.id))
    const [from, to] = [order.indexOf(this.lastPicked ?? id), order.indexOf(id)].sort((a, b) => a - b)
    const touched = range && from! >= 0 ? order.slice(from, to! + 1) : [id]
    const next = new Set(picked)
    for (const item of touched) {
      if (isPicked) next.add(item)
      else next.delete(item)
    }
    this.lastPicked = id
    this.setPicked(next)
  }

  setPicked(picked: ReadonlySet<string>): void {
    this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { picked }))
    this.ui.onPicked(picked)
  }

  /** 每个内容块有几条没解决的评论。 */
  setComments(comments: ReadonlyMap<string, number>): void {
    this.editor.view.dispatch(changeBlocks(this.editor.state.tr, { comments }))
  }

  /** 给这一块写评论。 */
  commentOn(id: string): void {
    this.comment(quoteIn(this.editor.state, id))
  }

  /** 给选中的文字写评论。先松开选区、把光标留在末尾，不然写完回来接着打字，会把选中的字换掉。 */
  comment(quoted: Quoted): void {
    const { state, view } = this.editor
    const { empty, to } = state.selection
    if (!empty) view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(to), -1)))
    this.ui.openComments(quoted)
  }

  setLayout(layout: Layout, kinds: readonly FieldKind[]): void {
    const { dom } = this.editor.view
    this.layout = layout
    this.kinds = kinds
    dom.dataset.layout = layout
    dom.dataset.kinds = kinds.join(' ')
    dom.style.setProperty('--columns', columnsOf(kinds))
    dom.style.setProperty('--table-width', tableWidth(kinds))
    this.measureSoon()
  }

  private elementOf(id: string): HTMLElement | null {
    const pos = findBlock(this.editor.state.doc, id)
    return pos === null ? null : (this.editor.view.nodeDOM(pos) as HTMLElement)
  }

  /** 把某个内容块滚动到最上面。 */
  reveal(id: string): void {
    this.elementOf(id)?.scrollIntoView({ block: 'start' })
  }

  /** 从别处跳过来：滚到中间，闪一下。 */
  point(id: string): void {
    const element = this.elementOf(id)
    if (element) point(element)
  }

  /** 正在看的是哪一块：光标所在的那块看得见就用它，否则用最上面露出来的那块。换视图时靠它停在原处。 */
  visibleBlock(): string | null {
    const { state, view } = this.editor
    const { $head } = state.selection
    const area = this.scroller.getBoundingClientRect()
    const top = area.top + (this.layout === 'table' ? TABLE_HEAD_HEIGHT : 0)
    let topmost: string | null = null
    let current: string | null = null
    state.doc.forEach((node, pos) => {
      const id = node.attrs.id as string | undefined
      if (!id) return
      const box = (view.nodeDOM(pos) as HTMLElement).getBoundingClientRect()
      // 只露出一条边的不算。
      if (box.bottom <= top + 12 || box.top >= area.bottom) return
      topmost ??= id
      if ($head.depth > 0 && $head.before(1) === pos) current = id
    })
    return current ?? topmost
  }

  /** 分镜表里超过四行的先收起，标出哪些镜有「展开」按钮。等这一帧排好版再量。 */
  private measureSoon(): void {
    if (this.measuring || this.layout !== 'table') return
    this.measuring = requestAnimationFrame(() => {
      this.measuring = 0
      const closed = [...this.editor.view.dom.querySelectorAll('.shot:not(.is-open, .is-active)')]
      const long = closed.map((shot) =>
        [...shot.querySelectorAll('.shot-body > p')].some((line) => line.scrollHeight > line.clientHeight + 1),
      )
      closed.forEach((shot, i) => shot.classList.toggle('is-long', long[i]))
    })
  }

  destroy(): void {
    cancelAnimationFrame(this.measuring)
    for (const cleanup of this.cleanups) cleanup()
    this.writing.clear()
    this.editor.destroy()
  }
}

/** 一份打开的剧本：和主机的连接，加上编辑器。 */
export interface Opened {
  session: ScriptSession
  editor: ScriptEditor
}

const sameWriters = (a: ReadonlyMap<string, Person>, b: ReadonlyMap<string, Person>): boolean =>
  a.size === b.size && [...a].every(([id, person]) => b.get(id)?.id === person.id)
