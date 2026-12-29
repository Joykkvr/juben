import { zodResolver } from '@hookform/resolvers/zod'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { create } from 'zustand'
import { useAction } from '@/lib/api.ts'
import { Button } from './ui/button.tsx'
import { Dialog, DialogActions } from './ui/dialog.tsx'
import { Field, Input } from './ui/input.tsx'

interface Question {
  title: string
  description?: ReactNode
  /** 要填一行字时才有，没有就只是确认。 */
  text?: { label: string; initial?: string; schema: z.ZodType<string, string> }
  action: string
  danger?: boolean
  /** 点了以后做什么。做成了才关掉弹窗：没做成时，填的字还在，可以再试。 */
  onSubmit: (text: string) => Promise<unknown>
}

const useQuestion = create<{ current: Question | null }>(() => ({ current: null }))

/** 弹窗问一行字，或者确认一个不容易挽回的操作。 */
export const ask = (question: Question) => useQuestion.setState({ current: question })

/** 放在页面最外层一次，上面的函数用它显示弹窗。 */
export function Asker() {
  const question = useQuestion((state) => state.current)
  return question && <QuestionDialog question={question} />
}

function QuestionDialog({ question }: { question: Question }) {
  const { title, description, text, action, danger, onSubmit } = question
  const { run, isPending } = useAction()
  const form = useForm({
    resolver: zodResolver(z.object({ value: text?.schema ?? z.string() })),
    defaultValues: { value: text?.initial ?? '' },
  })
  // 等的时候可能已经关掉，又打开了别的弹窗。
  const close = () => useQuestion.setState(({ current }) => (current === question ? { current: null } : {}))
  const submit = form.handleSubmit(({ value }) =>
    run(async () => {
      await onSubmit(value)
      close()
    }),
  )
  return (
    <Dialog onClose={close} title={title} description={description}>
      <form className="grid gap-4" onSubmit={submit}>
        {text && (
          <Field label={text.label} error={form.formState.errors.value?.message}>
            {(props) => (
              <Input {...props} {...form.register('value')} autoFocus onFocus={(event) => event.target.select()} />
            )}
          </Field>
        )}
        <DialogActions>
          <Button onClick={close}>取消</Button>
          <Button type="submit" variant={danger ? 'destructive' : 'primary'} disabled={isPending}>
            {action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
