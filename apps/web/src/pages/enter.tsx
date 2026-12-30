import { zodResolver } from '@hookform/resolvers/zod'
import { api, deviceName, healthSchema, paths, personName, RequestError, teamName } from '@juben/contract'
import type { Me } from '@juben/contract'
import { findInvite } from '@juben/shell'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation } from 'wouter'
import { z } from 'zod'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field, Input } from '@/components/ui/input.tsx'
import { call, messageOf, queryClient, request, useAction, useMe } from '@/lib/api.ts'
import { plume, viaShell } from '@/lib/plume.ts'

/** 给这台电脑起个默认名字，管理员在「团队」页靠它认是哪台。 */
function guessDevice(agent = navigator.userAgent): string {
  const system = agent.includes('Windows') ? 'Windows' : agent.includes('Mac') ? 'Mac' : '其他电脑'
  if (plume) return `${system} 上的 Plume`
  const browser = ['Edg', 'Firefox', 'Chrome', 'Safari'].find((name) => agent.includes(`${name}/`))
  return `${system} 上的 ${browser === 'Edg' ? 'Edge' : (browser ?? '浏览器')}`
}

/** 邀请码和本机钥匙放在 # 后面，浏览器不会把它发到服务器。 */
const secretFromUrl = () => decodeURIComponent(location.hash.slice(1))

function useEnter() {
  const [, navigate] = useLocation()
  return (me: Me) => {
    queryClient.setQueryData(['me'], me)
    navigate('/', { replace: true })
  }
}

const useHealth = () =>
  useQuery({
    queryKey: ['health'],
    queryFn: async () => healthSchema.parse(await (await request(paths.health)).json()),
  })

const linkSchema = z.object({
  link: z.string().refine(findInvite, '这不是邀请链接，请把管理员发来的整条粘贴进来'),
})

/** 没有登录，也不是从邀请链接进来的。 */
export function NotJoined() {
  const { run, isPending } = useAction()
  const form = useForm({ resolver: zodResolver(linkSchema), defaultValues: { link: '' } })
  const submit = form.handleSubmit(({ link }) =>
    run(async () => {
      const invite = findInvite(link)!
      // 链接可能是另一台主机的，应用要先记住新的主机。
      if (plume) await viaShell(plume.join(invite))
      else location.assign(invite)
    }),
  )
  return (
    <Notice title="这台电脑还没有加入">
      <p className="text-muted-foreground">请管理员在「团队」页给你发一个邀请链接，粘贴到这里。</p>
      <form className="grid w-full gap-4" onSubmit={submit}>
        <Field label="邀请链接" error={form.formState.errors.link?.message}>
          {(props) => <Input {...props} {...form.register('link')} autoFocus />}
        </Field>
        <Button type="submit" variant="primary" disabled={isPending}>
          加入
        </Button>
        {plume && (
          <Button variant="ghost" onClick={() => run(() => viaShell(plume!.chooseAgain()))}>
            重新选择这台电脑的用途
          </Button>
        )}
      </form>
    </Notice>
  )
}

/** 同事打开邀请链接。 */
export function JoinPage() {
  const me = useMe()
  const health = useHealth()
  const enter = useEnter()
  const { run, isPending } = useAction()
  const form = useForm({
    resolver: zodResolver(z.object({ deviceName })),
    defaultValues: { deviceName: guessDevice() },
  })

  if (me.data) {
    return (
      <Notice title={`这台电脑已经以「${me.data.user.name}」的身份加入`}>
        <p className="text-muted-foreground">这个邀请链接没有用掉，可以发给别人，或在另一台电脑上打开。</p>
        <Button asChild variant="primary">
          <Link href="/">进入</Link>
        </Button>
      </Notice>
    )
  }
  const submit = form.handleSubmit((body) =>
    run(async () => enter(await call(api.join, { body: { ...body, code: secretFromUrl() } }))),
  )
  return (
    <Notice title={`加入${health.data?.teamName ? `「${health.data.teamName}」` : ''}`}>
      <form className="grid w-full gap-4" onSubmit={submit}>
        <Field label="给这台电脑起个名字" error={form.formState.errors.deviceName?.message}>
          {(props) => <Input {...props} {...form.register('deviceName')} />}
        </Field>
        <p className="text-muted-foreground">以后直接打开就能用，没有密码。</p>
        <Button type="submit" variant="primary" disabled={isPending}>
          加入
        </Button>
        <Button asChild variant="ghost">
          <Link href="/">换一个邀请链接</Link>
        </Button>
      </form>
    </Notice>
  )
}

const setupSchema = z.object({ teamName, name: personName })

/** 主机那台电脑打开启动时显示的链接。第一次用来设置团队，以后直接进入。 */
export function OwnerPage() {
  const health = useHealth()
  if (health.isPending) return <Notice title="正在打开…" />
  if (health.isError) return <Notice title="连不上主机">{messageOf(health.error)}</Notice>
  return health.data.teamName === null ? <Setup /> : <OwnerEntry />
}

function Setup() {
  const enter = useEnter()
  const { run, isPending } = useAction()
  const form = useForm({ resolver: zodResolver(setupSchema), defaultValues: { teamName: '', name: '' } })
  const submit = form.handleSubmit((setup) =>
    run(async () => enter(await call(api.owner, { body: { key: secretFromUrl(), deviceName: guessDevice(), setup } }))),
  )
  return (
    <Notice title="这台电脑当主机">
      <p className="text-muted-foreground">所有剧本都存在这台电脑上，你是第一位管理员。</p>
      <form className="grid w-full gap-4" onSubmit={submit}>
        <Field label="团队名" error={form.formState.errors.teamName?.message}>
          {(props) => <Input {...props} {...form.register('teamName')} autoFocus />}
        </Field>
        <Field label="你的名字" error={form.formState.errors.name?.message}>
          {(props) => <Input {...props} {...form.register('name')} />}
        </Field>
        <Button type="submit" variant="primary" disabled={isPending}>
          开始使用
        </Button>
      </form>
    </Notice>
  )
}

function OwnerEntry() {
  const enter = useEnter()
  const entry = useQuery({
    queryKey: ['owner-entry'],
    queryFn: () => call(api.owner, { body: { key: secretFromUrl(), deviceName: guessDevice() } }),
    staleTime: Infinity,
    retry: false,
  })
  const entered = useRef(false)
  useEffect(() => {
    if (!entry.data || entered.current) return
    entered.current = true
    enter(entry.data)
  }, [entry.data, enter])
  if (!entry.isError) return <Notice title="正在进入…" />
  return (
    <Notice title="进不去">
      <p>{entry.error instanceof RequestError ? entry.error.message : '出错了，请再试一次'}</p>
    </Notice>
  )
}
