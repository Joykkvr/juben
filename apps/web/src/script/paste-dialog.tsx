import { useStore } from 'zustand'
import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { insertImported } from './editor/commands.ts'
import type { Opened } from './editor/editor.ts'
import { pastePlain } from './editor/paste.ts'
import { isEditable } from './session.ts'

/** 粘贴的文字里有镜头标记时，问按哪种方式粘贴。 */
export function PasteDialog({ opened, text, onClose }: { opened: Opened; text: string; onClose: () => void }) {
  const { view } = opened.editor.editor
  const canEdit = useStore(opened.session.store, isEditable)
  const paste = (work: () => void) => () => {
    work()
    onClose()
  }
  return (
    <Dialog
      onClose={onClose}
      title="粘贴的文字里有镜头标记"
      description={
        canEdit ? '按镜头导入会认出格、镜、时长和景别。' : '现在不能编辑。先别关，能编辑以后这里的按钮就能点了。'
      }
    >
      <DialogActions>
        <Button disabled={!canEdit} onClick={paste(() => pastePlain(view, text))}>
          按普通文字粘贴
        </Button>
        <Button
          variant="primary"
          disabled={!canEdit}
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
