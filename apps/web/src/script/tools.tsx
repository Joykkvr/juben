import { Redo02Icon, Undo02Icon } from '@hugeicons/core-free-icons'
import type { Outline } from '@juben/script'
import type { Command } from '@tiptap/pm/state'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button.tsx'
import type { ButtonProps } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Menu, MenuItem, MenuSeparator, SubMenu } from '@/components/ui/menu.tsx'
import { headingToSegment, newSegment, toShots, whyNotToShots } from './editor/commands.ts'
import type { Opened } from './editor/editor.ts'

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

export function EditTools({ opened: { editor, session } }: { opened: Opened }) {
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
      <ToolButton size="icon" aria-label="撤销" onClick={() => session.undo.undo()}>
        <Icon icon={Undo02Icon} />
      </ToolButton>
      <ToolButton size="icon" aria-label="重做" onClick={() => session.undo.redo()}>
        <Icon icon={Redo02Icon} />
      </ToolButton>
    </div>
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
        if (session.undo.undoStack.at(-1) === step) session.undo.undo()
        else toast.info('之后又改了别的，请按 Ctrl/Cmd + Z 一步步撤销')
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
  onClose: () => void
}

/** 镜和格右边「…」的菜单。 */
export function BlockMenu({ opened, outline, id, anchor, onClose }: BlockMenuProps) {
  const { actions } = opened.editor
  const isSegment = outline.segments.some((item) => item.id === id)
  return (
    <Menu anchor={anchor} onClose={onClose}>
      {isSegment ? (
        <SegmentItems opened={opened} id={id} />
      ) : (
        <>
          <MenuItem onSelect={() => actions.shift(id, -1)}>上移</MenuItem>
          <MenuItem onSelect={() => actions.shift(id, 1)}>下移</MenuItem>
          <SubMenu label="移到另一格">{segmentItems(outline, (target) => actions.moveToSegment([id], target))}</SubMenu>
          <MenuSeparator />
          <MenuItem onSelect={() => actions.addShotAfter(id)}>在下面插入一镜</MenuItem>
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

function SegmentItems({ opened, id }: { opened: Opened; id: string }) {
  const { actions } = opened.editor
  return (
    <>
      <MenuItem onSelect={() => actions.shiftSegment(id, -1)}>整格上移</MenuItem>
      <MenuItem onSelect={() => actions.shiftSegment(id, 1)}>整格下移</MenuItem>
      <MenuItem onSelect={() => actions.duplicate(actions.segmentIndexes(id))}>复制整格</MenuItem>
      <MenuSeparator />
      <MenuItem onSelect={() => actions.ungroup(id)}>取消这一格</MenuItem>
      <MenuItem danger onSelect={() => removeBlocks(opened, actions.segmentIndexes(id), '一格')}>
        删除整格和里面的镜
      </MenuItem>
    </>
  )
}
