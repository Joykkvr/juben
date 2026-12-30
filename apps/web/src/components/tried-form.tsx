import type { FormEventHandler, ReactNode } from 'react'
import type { useAction } from '@/lib/api.ts'
import { SaveProblem } from './save-problem.tsx'
import { Button } from './ui/button.tsx'

interface TriedFormProps {
  /** 填到一半，主机更新时先不刷新页面。 */
  isDirty: boolean
  /** 正在试，先不让改，不然会被存好的换掉。 */
  isBusy: boolean
  saving: ReturnType<typeof useAction>
  /** 「保存」旁边的说明。 */
  note: string
  onSubmit: FormEventHandler
  children: ReactNode
}

/** 填外面的接口用的表单：保存前先试一次，通了才存。 */
export const TriedForm = ({ isDirty, isBusy, saving, note, onSubmit, children }: TriedFormProps) => (
  <form className="rounded-lg border bg-card p-4" data-half-done={isDirty || isBusy || undefined} onSubmit={onSubmit}>
    <fieldset disabled={isBusy} className="grid min-w-0 gap-4">
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary">
          {saving.isPending ? '正在试…' : '保存'}
        </Button>
        <p className="text-[13px] text-muted-foreground">{note}</p>
      </div>
      {saving.error && <SaveProblem error={saving.error} prefix="没有保存：" />}
    </fieldset>
  </form>
)
