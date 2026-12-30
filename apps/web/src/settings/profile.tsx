import { zodResolver } from '@hookform/resolvers/zod'
import { api, personName } from '@juben/contract'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'
import { call, useAction } from '@/lib/api.ts'
import { useSignedIn } from '@/lib/me.ts'
import { Row, Section } from './section.tsx'

/** 自己改自己的名字。 */
export function Profile() {
  const { name } = useSignedIn().user
  const form = useForm({
    resolver: zodResolver(z.object({ name: personName })),
    // 管理员也能改别人的名字，框里跟着变，正在改的不动。
    values: { name },
    resetOptions: { keepDirtyValues: true },
  })
  const { errors, isDirty } = form.formState
  const { run, isPending } = useAction()
  const save = form.handleSubmit(({ name }) =>
    run(async () => {
      const { user } = await call(api.updateMe, { body: { name } })
      form.reset({ name: user.name }, { keepDirtyValues: false })
      toast.success('名字改好了')
    }),
  )
  return (
    <Section id="profile" title="个人">
      <form onSubmit={save} data-half-done={isDirty || undefined}>
        <Row
          label={
            <label htmlFor="profile-name">
              显示名 <span className="ml-2 text-xs text-muted-foreground">同事在剧本、评论和「团队」页看到的名字</span>
            </label>
          }
          notes={
            errors.name && (
              <p role="alert" className="text-destructive">
                {errors.name.message}
              </p>
            )
          }
        >
          <Input
            id="profile-name"
            aria-label="显示名"
            aria-invalid={Boolean(errors.name)}
            className="w-50"
            {...form.register('name')}
          />
          {isDirty && (
            <Button type="submit" size="sm" variant="primary" disabled={isPending}>
              {isPending ? '保存中…' : '保存'}
            </Button>
          )}
        </Row>
      </form>
    </Section>
  )
}
