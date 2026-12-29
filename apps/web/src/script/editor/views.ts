import { paths } from '@juben/contract'
import { FIELD_KINDS, formatSeconds, KIND_LABELS, parseSeconds, readShot, SHOT_SIZES } from '@juben/script'
import type { FieldKind } from '@juben/script'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Decoration, EditorView, NodeView } from '@tiptap/pm/view'
import { specOf } from './blocks.ts'
import { focusKind, moveCell, neighbourShot } from './commands.ts'
import { h, icon } from './dom.ts'

/** 镜和格上的按钮点了以后做什么，由页面提供。 */
export interface BlockUi {
  openMenu(id: string, anchor: HTMLElement): void
  openImages(id: string, anchor: HTMLElement): void
  openComments(id: string): void
  pick(id: string, picked: boolean, range: boolean): void
  startDrag(id: string, event: PointerEvent): void
  addShotAfter(id: string): void
  /** 分镜表里现在显示哪几列文字。 */
  visibleKinds(): readonly FieldKind[]
}

const WRITING = 'juben:writing'
/** 在景别、时长这些控件里改了哪一镜。没有这个标记时，按光标位置算。 */
export const writingTarget = (tr: { getMeta(key: string): unknown }) => tr.getMeta(WRITING) as string | undefined

/** 镜和格共同的部分：控件里的操作不交给编辑器，改值时写进文档。 */
abstract class BlockView implements NodeView {
  abstract dom: HTMLElement
  abstract contentDOM: HTMLElement
  protected node: PMNode
  protected readonly view: EditorView
  private readonly getPos: () => number | undefined

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node
    this.view = view
    this.getPos = getPos
  }

  protected abstract render(): void

  protected get id(): string {
    return String(this.node.attrs.id ?? '')
  }

  protected get pos(): number {
    return this.getPos() ?? 0
  }

  update(node: PMNode, _decorations?: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    if (node !== this.node) {
      this.node = node
      this.render()
    }
    return true
  }

  stopEvent(event: Event): boolean {
    return !this.contentDOM.contains(event.target as Node)
  }

  ignoreMutation(mutation: MutationRecord | { type: 'selection'; target: Node }): boolean {
    return !this.contentDOM.contains(mutation.target)
  }

  protected set(name: string, value: unknown): void {
    if (this.node.attrs[name] === value || !this.view.editable) return
    this.view.dispatch(this.view.state.tr.setNodeAttribute(this.pos, name, value).setMeta(WRITING, this.id))
  }

  /** 评论按钮：有没解决的评论时显示条数，没有时悬停才出现。只读时也能用。 */
  protected commentButton(open: (id: string) => void): HTMLButtonElement {
    const button = h('button', { type: 'button', className: 'block-comments' })
    // 按下时别把选中的文字弄没了，写评论时要引用它。
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => open(this.id))
    return button
  }

  protected showComments(button: HTMLButtonElement, count: number): void {
    if (button.dataset.count === String(count)) return
    button.dataset.count = String(count)
    button.title = count > 0 ? `${count} 条评论` : '写评论'
    button.classList.toggle('comment-mark', count > 0)
    button.replaceChildren(count > 0 ? String(count) : icon('comment'))
  }

  /** 填秒数的输入框：回车或离开时生效，填错就恢复原来的值，清空表示不填。 */
  protected secondsInput(name: string, label: string): HTMLInputElement {
    const input = h('input', { className: 'seconds-input', inputMode: 'decimal', ariaLabel: label })
    input.addEventListener('blur', () => {
      const text = input.value.trim()
      const value = text ? parseSeconds(text) : null
      // 没动过就不写：框里可能还是旧的值，写回去会盖掉别人刚填的。
      const isTouched = input.value !== input.defaultValue
      if (isTouched && (value !== null || !text)) this.set(name, value)
      this.render()
    })
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return
      if (event.key === 'Enter') input.blur()
      if (event.key === 'Escape') {
        this.showSeconds(input, name)
        input.blur()
      }
    })
    return input
  }

  protected showSeconds(input: HTMLInputElement, name: string): void {
    const value = this.node.attrs[name] as number | null
    input.value = input.defaultValue = value ? formatSeconds(value) : ''
  }

  /** 正在填的输入框不刷新，免得别人一改就把自己打到一半的内容冲掉。 */
  protected refreshSeconds(input: HTMLInputElement, name: string): void {
    if (document.activeElement !== input) this.showSeconds(input, name)
  }
}

export class ShotView extends BlockView {
  readonly dom: HTMLElement
  readonly contentDOM = h('div', { className: 'shot-body' })
  private readonly pickBox = h('input', { type: 'checkbox', ariaLabel: '勾选这一镜' })
  private readonly images = h('button', { type: 'button', className: 'shot-images' })
  private readonly size = h('select', { className: 'shot-size', ariaLabel: '景别' })
  private readonly seconds = this.secondsInput('seconds', '时长，秒')
  private readonly comments = this.commentButton((id) => this.ui.openComments(id))
  private readonly ui: BlockUi

  constructor(
    node: PMNode,
    decorations: readonly Decoration[],
    view: EditorView,
    getPos: () => number | undefined,
    ui: BlockUi,
  ) {
    super(node, view, getPos)
    this.ui = ui
    const grip = h('button', { type: 'button', className: 'shot-grip', title: '拖动调整顺序' }, icon('grip'))
    grip.addEventListener('pointerdown', (event) => ui.startDrag(this.id, event))
    this.pickBox.addEventListener('click', (event) => ui.pick(this.id, this.pickBox.checked, event.shiftKey))
    const more = h('button', { type: 'button', className: 'block-more', title: '更多操作' }, icon('more'))
    more.addEventListener('click', () => ui.openMenu(this.id, more))
    this.images.addEventListener('click', () => ui.openImages(this.id, this.images))
    this.size.addEventListener('focus', () => this.fillSizes())
    this.size.addEventListener('pointerdown', () => this.fillSizes())
    this.size.addEventListener('blur', () => this.render())
    this.size.addEventListener('change', () => {
      this.set('size', this.size.value || null)
      this.render()
    })
    const add = h('button', { type: 'button', className: 'shot-add', title: '在下面插入一镜' }, icon('plus'))
    add.addEventListener('click', () => ui.addShotAfter(this.id))
    const expand = h('button', { type: 'button', className: 'shot-expand' })
    expand.addEventListener('click', () => this.dom.classList.toggle('is-open'))

    this.dom = h(
      'section',
      { className: 'shot', data: { shot: '' } },
      h(
        'div',
        { className: 'shot-head', contentEditable: 'false' },
        h('span', { className: 'shot-pick' }, grip, this.pickBox),
        this.size,
        h('span', { className: 'shot-seconds' }, this.seconds),
        this.images,
        this.comments,
        more,
      ),
      // 底格放在正文前面，这样正文盖在上面，点到文字时是编辑器在处理。
      h(
        'div',
        { className: 'shot-cells', contentEditable: 'false' },
        ...FIELD_KINDS.map((kind) => this.cell(kind)),
        expand,
        add,
      ),
      this.contentDOM,
    )
    this.dom.addEventListener('keydown', (event) => this.onHeadTab(event))
    shotViews.set(this.dom, this)
    this.render()
    this.update(node, decorations)
  }

  /** 分镜表里每一列的底格。点空白处时，光标放到这一类文字里，没有就现建。 */
  private cell(kind: FieldKind): HTMLElement {
    const cell = h('div', { className: 'shot-cell', data: { cell: kind }, title: KIND_LABELS[kind] })
    cell.addEventListener('mousedown', (event) => {
      event.preventDefault()
      if (!this.view.editable) return
      this.view.dispatch(focusKind(this.view.state, this.pos, kind))
      this.view.focus()
    })
    return cell
  }

  protected render(): void {
    const { size, images } = readShot(this.node)
    // 下拉框平时只放当前这一个选项，几百镜时能少建几千个元素。正在选的时候要留着全部选项。
    if (document.activeElement !== this.size) {
      this.size.replaceChildren(h('option', { value: size ?? '', textContent: size ?? '景别' }))
    } else if (this.size.value !== (size ?? '')) this.size.value = size ?? ''
    this.size.classList.toggle('is-blank', size === null)
    this.refreshSeconds(this.seconds, 'seconds')
    const [cover] = images
    const thumbnail = cover ? h('img', { src: paths.thumbnail(cover), alt: '', loading: 'lazy' }) : icon('image')
    this.images.replaceChildren(
      thumbnail,
      ...(images.length > 0 ? [h('span', { textContent: String(images.length) })] : []),
    )
    this.images.title = images.length > 0 ? `${images.length} 张参考图` : '加参考图'
    this.images.classList.toggle('is-blank', images.length === 0)
  }

  private fillSizes(): void {
    if (this.size.options.length > 1) return
    const { size } = readShot(this.node)
    this.size.replaceChildren(
      h('option', { value: '', textContent: '不选' }),
      ...SHOT_SIZES.map((name) => h('option', { value: name, textContent: name })),
    )
    this.size.value = size ?? ''
  }

  focusControl(control: 'size' | 'seconds'): void {
    if (control === 'size') this.size.focus()
    else this.seconds.select()
  }

  private onHeadTab(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.isComposing) return
    if (event.target !== this.size && event.target !== this.seconds) return
    event.preventDefault()
    const { state } = this.view
    if (event.target === this.size && !event.shiftKey) return this.seconds.select()
    if (event.target === this.seconds && event.shiftKey) return this.size.focus()
    const kinds = this.ui.visibleKinds()
    const target = event.shiftKey ? neighbourShot(state.doc, state.doc.resolve(this.pos).index(), -1) : this.pos
    if (target === null || kinds.length === 0) return
    this.view.focus()
    this.view.dispatch(focusKind(this.view.state, target, kinds.at(event.shiftKey ? -1 : 0)!))
  }

  override update(node: PMNode, decorations: readonly Decoration[]): boolean {
    const { picked = false, comments = 0 } = specOf(decorations)
    this.pickBox.checked = picked
    this.showComments(this.comments, comments)
    return super.update(node)
  }
}

const shotViews = new WeakMap<Node, ShotView>()

export class SegmentView extends BlockView {
  readonly dom: HTMLElement
  readonly contentDOM = h('div', { className: 'segment-title' })
  private readonly target = this.secondsInput('targetSeconds', '这一格的目标时长，秒')
  private readonly total = h('span', { className: 'segment-total' })
  private readonly missing = h('span', { className: 'segment-missing' })
  private readonly comments: HTMLButtonElement

  constructor(
    node: PMNode,
    decorations: readonly Decoration[],
    view: EditorView,
    getPos: () => number | undefined,
    ui: BlockUi,
  ) {
    super(node, view, getPos)
    this.comments = this.commentButton((id) => ui.openComments(id))
    const more = h('button', { type: 'button', className: 'block-more', title: '更多操作' }, icon('more'))
    more.addEventListener('click', () => ui.openMenu(this.id, more))
    this.dom = h(
      'div',
      { className: 'segment', data: { segment: '' } },
      this.contentDOM,
      h(
        'div',
        { className: 'segment-tools', contentEditable: 'false' },
        this.missing,
        this.total,
        this.target,
        '秒',
        this.comments,
        more,
      ),
    )
    this.render()
    this.update(node, decorations)
  }

  override update(node: PMNode, decorations: readonly Decoration[]): boolean {
    const { total = '', missing = 0, target = '', comments = 0 } = specOf(decorations)
    this.showComments(this.comments, comments)
    this.total.textContent = `合计 ${total} /`
    this.missing.textContent = missing > 0 ? `${missing} 镜没填时长` : ''
    // 没有单独设过时，用浅色显示整份剧本的默认值。
    this.target.placeholder = target
    return super.update(node)
  }

  protected render(): void {
    this.refreshSeconds(this.target, 'targetSeconds')
    this.contentDOM.classList.toggle('is-blank', this.node.content.size === 0)
  }
}

/** Tab 到了景别或时长：焦点离开正文，放到那一镜的控件上。 */
export function tabToCell(view: EditorView, kinds: readonly FieldKind[], direction: 1 | -1): boolean {
  const target = moveCell(view.state, kinds, direction)
  if (!target) return false
  if ('tr' in target) view.dispatch(target.tr)
  else if (target.head) {
    const dom = view.nodeDOM(target.head.shotPos)
    if (dom) shotViews.get(dom)?.focusControl(target.head.control)
  }
  return true
}
