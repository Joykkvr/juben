import type { Person } from '@juben/contract'
import { CONTENT_FIELD, createExtensions, Segment, Shot } from '@juben/script'
import type { Outline } from '@juben/script'
import { Editor, Extension } from '@tiptap/core'
import { Collaboration } from '@tiptap/extension-collaboration'
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
import type { Command } from '@tiptap/pm/state'
import { isEditable } from '../session.ts'
import type { ScriptSession } from '../session.ts'
import { Actions } from './actions.ts'
import { blockIdAt, blocksOf, blocksPlugin, changeBlocks, posOf } from './blocks.ts'
import * as commands from './commands.ts'
import { idsPlugin, isFromCollab, writersPlugin } from './guards.ts'
import { kindLabelRule, shotMarkerRule } from './input-rules.ts'
import { SegmentView, ShotView, writingTarget } from './views.ts'
import type { BlockUi } from './views.ts'
import { WritingMarks } from './writing.ts'

export interface EditorUi extends BlockUi {
  /** 别人正在写，操作被拦下。 */
  onBlocked(names: string[]): void
  onOutline(outline: Outline): void
}

/** 剧本编辑器。 */
export class ScriptEditor {
  readonly editor: Editor
  readonly actions: Actions
  private readonly session: ScriptSession
  private readonly ui: EditorUi
  private readonly writing: WritingMarks
  private readonly cleanups: (() => void)[] = []
  private pointerDown = false

  constructor(mount: HTMLElement, session: ScriptSession, ui: EditorUi) {
    this.session = session
    this.ui = ui
    this.writing = new WritingMarks((ids) => session.setPresence('writing', ids))
    this.editor = new Editor({
      element: mount,
      editable: false,
      injectCSS: false,
      editorProps: {
        attributes: {
          class: 'script-editor',
          spellcheck: 'false',
          'aria-label': '剧本正文',
          'data-layout': 'script',
        },
      },
      extensions: [
        ...createExtensions({
          shot: Shot.extend({
            addNodeView:
              () =>
              ({ node, view, getPos }) =>
                new ShotView(node, view, getPos, ui),
          }),
          segment: Segment.extend({
            addNodeView:
              () =>
              ({ node, decorations, view, getPos }) =>
                new SegmentView(node, decorations, view, getPos, ui),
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
      if (transaction.docChanged) ui.onOutline(blocksOf(editor.state).outline)
      this.syncActive()
    })
    this.followSession()
    this.followPointer()
    this.followInputMethod()
  }

  private behaviour(): Extension {
    const run = (command: Command) => () => command(this.editor.state, this.editor.view.dispatch, this.editor.view)
    const shift = (direction: 1 | -1) => () => {
      const shot = commands.shotAround(this.editor.state.selection.$head)
      if (shot) this.actions.shift(String(shot.attrs.id), direction)
      return shot !== null
    }
    return Extension.create({
      name: 'juben',
      priority: 1000,
      addKeyboardShortcuts: () => ({
        Enter: run(commands.enter),
        'Shift-Enter': run(commands.splitField),
        'Mod-Enter': run(commands.nextShot),
        Backspace: run(commands.backspace('script')),
        Delete: run(commands.forwardDelete),
        'Alt-ArrowUp': shift(-1),
        'Alt-ArrowDown': shift(1),
      }),
      addInputRules: () => [shotMarkerRule(), kindLabelRule(() => 'script')],
      addProseMirrorPlugins: () => [blocksPlugin(), idsPlugin(), writersPlugin((names) => this.ui.onBlocked(names))],
    })
  }

  /** 能不能写、默认目标时长、谁在写，都跟着会话走。 */
  private followSession(): void {
    const follow = () => {
      const state = this.session.store.getState()
      const editable = isEditable(state)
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
    follow()
    this.cleanups.push(this.session.store.subscribe(follow))
  }

  /** 鼠标按着时先不展开和收起：排版一动，正在点的位置就变了，会误选一大段。 */
  private followPointer(): void {
    const down = () => (this.pointerDown = true)
    const up = () => {
      this.pointerDown = false
      this.syncActive()
    }
    this.editor.view.dom.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    this.cleanups.push(() => window.removeEventListener('pointerup', up))
  }

  /** 拼音选成字之前，先不合并别人的改动。 */
  private followInputMethod(): void {
    const { view } = this.editor
    const { provider } = this.session
    view.dom.addEventListener('compositionstart', () => provider.pause())
    view.dom.addEventListener('compositionend', () => {
      // 选字之后，编辑器还要 20 毫秒才收完尾。这期间又开始拼下一个词，就继续等。
      setTimeout(() => {
        if (!view.composing) provider.resume()
      }, 30)
    })
  }

  private syncActive(): void {
    if (this.pointerDown || this.editor.isDestroyed) return
    const { state, view } = this.editor
    const shot = commands.shotAround(state.selection.$head)
    const activeId = shot ? String(shot.attrs.id) : null
    if (activeId !== blocksOf(state).activeId) view.dispatch(changeBlocks(state.tr, { activeId }))
  }

  /** 把某个内容块滚动到最上面。 */
  reveal(id: string): void {
    const pos = posOf(this.editor.state.doc, id)
    if (pos !== null) (this.editor.view.nodeDOM(pos) as HTMLElement).scrollIntoView({ block: 'start' })
  }

  destroy(): void {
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
