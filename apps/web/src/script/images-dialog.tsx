import { Add01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { IMAGE_TYPES, paths } from '@juben/contract'
import type { OutlineShot } from '@juben/script'
import { useRef, useState } from 'react'
import { useStore } from 'zustand'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { cn } from '@/lib/cn.ts'
import type { Opened } from './editor/editor.ts'
import { imagesIn } from './editor/paste.ts'
import { isEditable } from './session.ts'

interface ImagesDialogProps {
  opened: Opened
  shot: OutlineShot
  onAdd: (files: File[]) => void
  onClose: () => void
}

/** 一镜的参考图：加、删、拖动换顺序。第一张是故事板封面。 */
export function ImagesDialog({ opened, shot, onAdd, onClose }: ImagesDialogProps) {
  const { actions } = opened.editor
  const canEdit = useStore(opened.session.store, isEditable)
  const picker = useRef<HTMLInputElement>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  return (
    <Dialog
      open
      onClose={onClose}
      title={`第 ${shot.no} 镜的参考图`}
      description={
        canEdit ? '可以拖进来、粘贴或选文件，单张不超过 20 MB。拖动图片换顺序，第一张用作故事板封面。' : undefined
      }
      className="max-w-2xl"
    >
      <div
        className="grid gap-3"
        onPaste={(event) => canEdit && onAdd(imagesIn(event.clipboardData))}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          if (canEdit) onAdd(imagesIn(event.dataTransfer))
        }}
      >
        {shot.images.length === 0 && !canEdit && <p className="text-muted-foreground">没有参考图</p>}
        <ul className="grid grid-cols-3 gap-3">
          {shot.images.map((id, index) => (
            <li
              key={id}
              draggable={canEdit}
              onDragStart={() => setDragged(id)}
              onDragEnd={() => setDragged(null)}
              onDrop={(event) => {
                if (!dragged) return
                event.stopPropagation()
                event.preventDefault()
                if (dragged !== id) actions.moveImage(shot.id, dragged, index)
              }}
              className={cn('relative rounded-md border bg-secondary', dragged === id && 'opacity-40')}
            >
              <a href={paths.asset(id)} target="_blank" rel="noreferrer" draggable={false}>
                <img
                  src={paths.thumbnail(id)}
                  alt={`参考图 ${index + 1}`}
                  draggable={false}
                  className="aspect-square w-full rounded-md object-contain"
                />
              </a>
              {canEdit && (
                <Button
                  size="icon"
                  variant="secondary"
                  aria-label={`删掉参考图 ${index + 1}`}
                  className="absolute top-1.5 right-1.5 size-7 bg-card"
                  onClick={() => actions.removeImage(shot.id, id)}
                >
                  <Icon icon={Cancel01Icon} size={14} />
                </Button>
              )}
            </li>
          ))}
          {canEdit && (
            <li>
              <button
                type="button"
                onClick={() => picker.current!.click()}
                className="grid aspect-square w-full place-content-center justify-items-center gap-1 rounded-md border border-dashed border-input text-[13px] text-muted-foreground hover:bg-secondary"
              >
                <Icon icon={Add01Icon} size={20} />
                选图片
              </button>
              <input
                ref={picker}
                type="file"
                hidden
                multiple
                aria-label="选参考图"
                accept={IMAGE_TYPES.join(',')}
                onChange={(event) => {
                  onAdd([...(event.target.files ?? [])])
                  event.target.value = ''
                }}
              />
            </li>
          )}
        </ul>
      </div>
    </Dialog>
  )
}
