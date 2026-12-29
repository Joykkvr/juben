import { Button } from '@/components/ui/button.tsx'
import { Dialog, DialogActions } from '@/components/ui/dialog.tsx'
import { insertImported } from './editor/commands.ts'
import type { Opened } from './editor/editor.ts'
import { pastePlain } from './editor/paste.ts'

/** 粘贴的文字里有镜头标记时，问按哪种方式粘贴。 */
export function PasteDialog({ opened, text, onClose }: { opened: Opened; text: string; onClose: () => void }) {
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
