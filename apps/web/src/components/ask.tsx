import { zodResolver } from '@hookform/resolvers/zod'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { create } from 'zustand'
import { Button } from './ui/button.tsx'
import { Dialog, DialogActions } from './ui/dialog.tsx'
import { Field, Input } from './ui/input.tsx'

interface Question {
  title: string
  description?: ReactNode
  /** 有 text 时要填一行字，没有就只是确认。 */
  text?: { label: string; initial?: string; schema: z.ZodType<string, string> }
  action: string
  danger?: boolean
  answer: (value: string | null) => void
}

const useQuestion = create<{ current: Question | null }>(() => ({ current: null }))

const ask = (question: Omit<Question, 'answer'>) =>
  new Promise<string | null>((resolve) => {
    const answer = (value: string | null) => {
      useQuestion.setState({ current: null })
      resolve(value)
    }
    useQuestion.setState({ current: { ...question, answer } })
  })

/** 弹窗问一行字，取消时返回 null。 */
export const askText = (question: Omit<Question, 'answer' | 'danger'> & Required<Pick<Question, 'text'>>) =>
  ask(question)

/** 弹窗确认一个不容易挽回的操作。 */
export const askConfirm = async (question: Omit<Question, 'answer' | 'text'>): Promise<boolean> =>
  (await ask(question)) !== null

/** 放在页面最外层一次，上面两个函数用它显示弹窗。 */
export function Asker() {
  const question = useQuestion((state) => state.current)
  return question && <QuestionDialog question={question} />
}

function QuestionDialog({ question: { title, description, text, action, danger, answer } }: { question: Question }) {
  const form = useForm({
    resolver: zodResolver(z.object({ value: text?.schema ?? z.string() })),
    defaultValues: { value: text?.initial ?? '' },
  })
  return (
    <Dialog open onClose={() => answer(null)} title={title} description={description}>
      <form className="grid gap-4" onSubmit={form.handleSubmit(({ value }) => answer(value))}>
        {text && (
          <Field label={text.label} error={form.formState.errors.value?.message}>
            {(props) => (
              <Input {...props} {...form.register('value')} autoFocus onFocus={(event) => event.target.select()} />
            )}
          </Field>
        )}
        <DialogActions>
          <Button onClick={() => answer(null)}>取消</Button>
          <Button type="submit" variant={danger ? 'destructive' : 'primary'}>
            {action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
