import { Redo02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import { FIELD_KINDS, KIND_LABELS, SHOT_SIZES } from '@juben/script'
import type { FieldKind, Outline, OutlineSegment } from '@juben/script'
import type { Command } from '@tiptap/pm/state'
import { toast } from 'sonner'
import { useStore } from 'zustand'
import { Button } from '@/components/ui/button.tsx'
import type { ButtonProps } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Menu, MenuCheck, MenuItem, MenuSeparator, SubMenu } from '@/components/ui/menu.tsx'
import { usePreferences } from '@/lib/preferences.ts'
import { headingToSegment, newSegment, toShots, whyNotToShots } from './editor/commands.ts'
import type { Opened } from './editor/editor.ts'
import { copySegment, downloadSegment } from './export.ts'
import { isEditable } from './session.ts'

/** 按下按钮时不抢走正文里的光标。 */
const ToolButton = (props: ButtonProps) => (
  <Button size="sm" variant="ghost" onMouseDown={(event) => event.preventDefault()} {...props} />
)

/** 各格的标签，点一下跳过去。 */
export function SegmentTabs({ outline, onOpen }: { outline: Outline; onOpen: (id: string) => void }) {
  return (
    <nav aria-label="格" className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
      {outline.segments.map(({ id, title, shots, status }) => {
        const target = id ?? shots[0]!.id
        return (
          <button
            key={target}
            type="button"
            title={title}
            onClick={() => onOpen(target)}
            className="flex max-w-44 shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] hover:bg-secondary"
          >
            <span className="truncate">{title || '没有标题'}</span>
            {(status === 'mismatch' || status === 'missing') && (
              <span title="合计和目标时长不一致" className="size-1.5 shrink-0 rounded-full bg-destructive" />
            )}
          </button>
        )
      })}
    </nav>
  )
}

export function EditTools({ opened: { editor } }: { opened: Opened }) {
  const run = (command: Command, why?: () => string | null) => () => {
    const { state, view } = editor.editor
    if (!command(state, view.dispatch, view)) toast.info(why?.() ?? '光标在这里时用不了')
    view.focus()
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      <ToolButton onClick={run(toShots, () => whyNotToShots(editor.editor.state))}>切成镜头</ToolButton>
      <ToolButton onClick={run(headingToSegment, () => '先把光标放到要当格标题的那一行')}>设为格</ToolButton>
      <ToolButton onClick={run(newSegment)}>新建一格</ToolButton>
      <ToolButton size="icon" aria-label="撤销" onClick={() => editor.step('undo')}>
        <Icon icon={Undo02Icon} />
      </ToolButton>
      <ToolButton size="icon" aria-label="重做" onClick={() => editor.step('redo')}>
        <Icon icon={Redo02Icon} />
      </ToolButton>
    </div>
  )
}

export function ColumnMenu({ kinds }: { kinds: readonly FieldKind[] }) {
  const toggle = (kind: FieldKind, shown: boolean) =>
    usePreferences.setState(({ columns }) => ({ columns: { ...columns, [kind]: shown } }))
  return (
    <Menu trigger={<ToolButton>列</ToolButton>}>
      {FIELD_KINDS.map((kind) => (
        <MenuCheck key={kind} checked={kinds.includes(kind)} onCheckedChange={(shown) => toggle(kind, shown)}>
          {KIND_LABELS[kind]}
        </MenuCheck>
      ))}
    </Menu>
  )
}

/** 删除后给一个「撤销」。之后又改了别的，就不能直接撤这一步了。 */
export function removeBlocks({ editor, session }: Opened, indexes: number[], what: string): void {
  if (!editor.actions.remove(indexes)) return
  const step = session.undo.undoStack.at(-1)
  toast(`已删除${what}`, {
    action: {
      label: '撤销',
      onClick: () => {
        if (session.undo.undoStack.at(-1) !== step) toast.info('之后又改了别的，请按 Ctrl/Cmd + Z 一步步撤销')
        else if (!editor.step('undo')) toast.info('现在不能编辑，撤销不了')
      },
    },
  })
}

const segmentItems = (outline: Outline, onSelect: (segmentId: string) => void) =>
  outline.segments.map(
    ({ id, title }) =>
      id && (
        <MenuItem key={id} onSelect={() => onSelect(id)}>
          {title || '没有标题的格'}
        </MenuItem>
      ),
  )

interface BlockMenuProps {
  opened: Opened
  outline: Outline
  id: string
  anchor: HTMLElement
  onImages: () => void
  onClose: () => void
}

/** 镜和格右边「…」的菜单。 */
export function BlockMenu({ opened, outline, id, anchor, onImages, onClose }: BlockMenuProps) {
  const canEdit = useStore(opened.session.store, isEditable)
  const { actions } = opened.editor
  const segment = outline.segments.find((item) => item.id === id)
  return (
    <Menu anchor={anchor} onClose={onClose}>
      {segment ? (
        <SegmentItems opened={opened} segment={segment} canEdit={canEdit} />
      ) : (
        <>
          <MenuItem onSelect={() => actions.shift(id, -1)}>上移</MenuItem>
          <MenuItem onSelect={() => actions.shift(id, 1)}>下移</MenuItem>
          <SubMenu label="移到另一格">{segmentItems(outline, (target) => actions.moveToSegment([id], target))}</SubMenu>
          <MenuSeparator />
          <MenuItem onSelect={() => actions.addShotAfter(id)}>在下面插入一镜</MenuItem>
          <MenuItem onSelect={onImages}>参考图</MenuItem>
          <MenuItem onSelect={() => actions.duplicate(actions.indexesOf([id]))}>复制</MenuItem>
          <MenuSeparator />
          <MenuItem danger onSelect={() => removeBlocks(opened, actions.indexesOf([id]), '一镜')}>
            删除
          </MenuItem>
        </>
      )}
    </Menu>
  )
}

function SegmentItems({ opened, segment, canEdit }: { opened: Opened; segment: OutlineSegment; canEdit: boolean }) {
  const { actions } = opened.editor
  const id = segment.id!
  return (
    <>
      <MenuItem onSelect={() => copySegment(opened, id)}>复制这一格的 Markdown</MenuItem>
      <MenuItem onSelect={() => downloadSegment(opened, segment)}>导出这一格</MenuItem>
      {canEdit && (
        <>
          <MenuSeparator />
          <MenuItem onSelect={() => actions.shiftSegment(id, -1)}>整格上移</MenuItem>
          <MenuItem onSelect={() => actions.shiftSegment(id, 1)}>整格下移</MenuItem>
          <MenuItem onSelect={() => actions.duplicate(actions.segmentIndexes(id))}>复制整格</MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => actions.ungroup(id)}>取消这一格</MenuItem>
          <MenuItem danger onSelect={() => removeBlocks(opened, actions.segmentIndexes(id), '一格')}>
            删除整格和里面的镜
          </MenuItem>
        </>
      )}
    </>
  )
}

interface BatchBarProps {
  opened: Opened
  outline: Outline
  picked: ReadonlySet<string>
}

/** 勾选了几镜以后出现，对它们一起操作。 */
export function BatchBar({ opened, outline, picked }: BatchBarProps) {
  const { actions } = opened.editor
  // 勾选以后被别人删掉的不算。
  const ids = outline.segments.flatMap(({ shots }) => shots.map(({ id }) => id)).filter((id) => picked.has(id))
  const canEdit = useStore(opened.session.store, isEditable)
  if (ids.length === 0 || !canEdit) return null
  const clear = () => opened.editor.setPicked(new Set())
  return (
    <div
      role="toolbar"
      aria-label="批量操作"
      className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border bg-card p-1.5 pl-3 shadow-float"
    >
      <span className="mr-2 text-[13px] whitespace-nowrap">已选 {ids.length} 镜</span>
      <Menu trigger={<ToolButton>改景别</ToolButton>}>
        {SHOT_SIZES.map((size) => (
          <MenuItem key={size} onSelect={() => actions.setSize(ids, size)}>
            {size}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onSelect={() => actions.setSize(ids, null)}>不选</MenuItem>
      </Menu>
      <Menu trigger={<ToolButton>移到</ToolButton>}>
        {segmentItems(outline, (target) => actions.moveToSegment(ids, target))}
      </Menu>
      <ToolButton onClick={() => actions.duplicate(actions.indexesOf(ids))}>复制</ToolButton>
      <ToolButton
        className="text-destructive"
        onClick={() => removeBlocks(opened, actions.indexesOf(ids), `${ids.length} 镜`)}
      >
        删除
      </ToolButton>
      <ToolButton onClick={clear}>取消</ToolButton>
    </div>
  )
}
