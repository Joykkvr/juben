import { isUnanswered, messageOf } from '@/lib/api.ts'

interface SaveProblemProps {
  error: unknown
  /** 写在原因前面。原因里自己说了没有保存的，就不用写。 */
  prefix?: string
  /** 存的那个按钮上写的是什么。 */
  action?: string
}

/** 没存成的原因。提示条一会儿就没了，所以也留在表单里。 */
export const SaveProblem = ({ error, prefix = '', action = '保存' }: SaveProblemProps) => (
  <p role="alert" className="text-[13px] text-destructive wrap-anywhere">
    {isUnanswered(error)
      ? `没有收到主机的回话，不知道存好没有。网好了以后再点一次「${action}」。`
      : prefix + messageOf(error)}
  </p>
)
