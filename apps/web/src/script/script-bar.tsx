import {
  ArrowLeft01Icon,
  Comment01Icon,
  Download01Icon,
  MoreHorizontalIcon,
  WorkHistoryIcon,
} from '@hugeicons/core-free-icons'
import { api, scriptTitle, targetSeconds } from '@juben/contract'
import { formatSeconds, parseSeconds } from '@juben/script'
import { useQuery } from '@tanstack/react-query'
import { Fragment } from 'react'
import { Link } from 'wouter'
import { z } from 'zod'
import { useStore } from 'zustand'
import { ask } from '@/components/ask.tsx'
import { Avatar } from '@/components/avatar.tsx'
import { StatusTag } from '@/components/status-tag.tsx'
import { Button, WideOnly } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { call } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatClock } from '@/lib/format.ts'
import type { Opened } from './editor/editor.ts'
import { copyWhole, downloadExcel, downloadWhole } from './export.ts'
import { Review } from './review.tsx'
import type { ReviewProps } from './review.tsx'
import { isEditable } from './session.ts'
import { StoryboardButton } from './storyboard.tsx'

export const VIEWS = { script: '剧本', table: '分镜表', board: '故事板' } as const
export type View = keyof typeof VIEWS
/** 正文右边打开的面板。 */
export type Panel = 'comments' | 'history'

/** 输入「12」「12.5 秒」都行。 */
const targetText = z
  .string()
  .refine((text) => targetSeconds.safeParse(parseSeconds(text)).success, '请填 0.1 到 600 之间的秒数')

export interface ScriptBarProps extends ReviewProps {
  view: View
  onView: (view: View) => void
  panel: Panel | null
  onPanel: (panel: Panel | null) => void
  /** 没解决的评论有几条。 */
  commentCount: number
}

/** 剧本自己的一栏，在导航栏下面。手机上放不下，左右划。 */
export function ScriptBar({ view, onView, panel, onPanel, commentCount, ...review }: ScriptBarProps) {
  const { scriptId, opened } = review
  const state = useStore(opened.session.store)
  const { status, title, defaultTarget } = state
  const script = useQuery({
    queryKey: ['script', scriptId],
    queryFn: () => call(api.script, { params: { id: scriptId } }),
  })
  const update = (body: { title?: string; defaultTarget?: number }) =>
    call(api.updateScript, { params: { id: scriptId }, body })

  const rename = () =>
    ask({
      title: '改剧本名',
      text: { label: '剧本名', initial: title, schema: scriptTitle },
      action: '保存',
      onSubmit: (next) => update({ title: next }),
    })
  const retarget = () =>
    ask({
      title: '每格默认目标时长',
      description: '没有单独设过目标时长的格都用这个值。',
      text: { label: '秒', initial: formatSeconds(defaultTarget), schema: targetText },
      action: '保存',
      onSubmit: (next) => update({ defaultTarget: parseSeconds(next)! }),
    })
  const toggle = (name: Panel) => ({
    'aria-pressed': panel === name,
    className: 'aria-pressed:bg-secondary',
    onClick: () => onPanel(panel === name ? null : name),
  })

  return (
    <section
      aria-label="剧本"
      className="flex h-13 shrink-0 items-center gap-3 border-y bg-panel px-3 max-md:overflow-x-auto max-md:[scrollbar-width:none] max-md:*:shrink-0"
    >
      <Button asChild variant="ghost" size="icon">
        <Link href={script.data ? `/projects/${script.data.projectId}` : '/'} aria-label="回到剧本列表">
          <Icon icon={ArrowLeft01Icon} />
        </Link>
      </Button>
      <h1 className="max-w-72 truncate font-semibold max-md:max-w-32" title={title}>
        {title}
      </h1>
      {status && <StatusTag status={status} />}
      <nav aria-label="视图" className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
        {(Object.keys(VIEWS) as View[]).map((name, index) => (
          <Fragment key={name}>
            {index > 0 && <span aria-hidden>›</span>}
            <button
              type="button"
              aria-current={view === name ? 'page' : undefined}
              onClick={() => onView(name)}
              className={cn(
                'rounded-md px-2.5 py-1 hover:text-foreground max-xl:px-1.5',
                view === name && 'bg-secondary font-medium text-foreground',
              )}
            >
              {VIEWS[name]}
            </button>
          </Fragment>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <SaveStatus opened={opened} />
        <People opened={opened} />
        <StoryboardButton scriptId={scriptId} opened={opened} />
        <Button size="sm" aria-label={`评论 ${commentCount || ''}`.trim()} title="评论" {...toggle('comments')}>
          <Icon icon={Comment01Icon} />
          <WideOnly>评论</WideOnly>
          {commentCount > 0 && <span className="tabular-nums">{commentCount}</span>}
        </Button>
        <Button size="sm" aria-label="版本" title="版本" {...toggle('history')}>
          <Icon icon={WorkHistoryIcon} />
          <WideOnly>版本</WideOnly>
        </Button>
        <Menu
          trigger={
            <Button size="sm" aria-label="导出" title="导出">
              <Icon icon={Download01Icon} />
              <WideOnly>导出</WideOnly>
            </Button>
          }
        >
          <MenuItem onSelect={() => downloadWhole(opened)}>导出 Markdown</MenuItem>
          <MenuItem onSelect={() => copyWhole(opened)}>复制全文 Markdown</MenuItem>
          <MenuItem onSelect={() => downloadExcel(opened, scriptId)}>导出分镜表 Excel</MenuItem>
        </Menu>
        <Review key={status} {...review} />
        {isEditable(state) && (
          <Menu
            trigger={
              <Button variant="ghost" size="icon" aria-label="剧本设置">
                <Icon icon={MoreHorizontalIcon} />
              </Button>
            }
          >
            <MenuItem onSelect={rename}>改剧本名</MenuItem>
            <MenuItem onSelect={retarget}>每格默认 {formatSeconds(defaultTarget)} 秒…</MenuItem>
          </Menu>
        )}
      </div>
    </section>
  )
}

/** 窗口窄的时候不写几点存的，位置留给剧本名。 */
const saved = (time: string) => (
  <>
    已保存<WideOnly>{` ${time}`}</WideOnly>
  </>
)

function SaveStatus({ opened }: { opened: Opened }) {
  const { phase, online, save } = useStore(opened.session.store)
  const text =
    phase === 'opening'
      ? '正在打开…'
      : !online
        ? '和主机断开了'
        : save.state === 'saved'
          ? saved(formatClock(save.at))
          : save.state === 'saving'
            ? '保存中'
            : save.state === 'refused'
              ? '没有存进去'
              : '保存失败'
  const isBad = phase !== 'opening' && (!online || save.state === 'failed' || save.state === 'refused')
  return (
    <span
      role="status"
      className={cn(
        'mr-1 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums',
        isBad && 'text-destructive',
      )}
    >
      {text}
    </span>
  )
}

/** 头像最多排这么多个，再多就写还有几个人。 */
const MAX_FACES = 4

/** 其他正开着这份剧本的人，同一个人开几个窗口只显示一次。 */
function People({ opened }: { opened: Opened }) {
  const others = useStore(opened.session.store, (state) => state.others)
  const people = [...new Map(others.map(({ user }) => [user.id, user])).values()].filter(
    ({ id }) => id !== opened.session.me.id,
  )
  if (people.length === 0) return null
  const names = people.map(({ name }) => name).join('、')
  const faces = people.slice(0, people.length > MAX_FACES ? MAX_FACES - 1 : MAX_FACES)
  return (
    <div className="flex -space-x-1.5" aria-label={`在线：${names}`}>
      {faces.map((person) => (
        <Avatar key={person.id} person={person} />
      ))}
      {people.length > faces.length && (
        <span
          title={names}
          className="z-1 grid size-7 shrink-0 place-items-center rounded-full border bg-secondary text-xs font-semibold tabular-nums"
        >
          +{people.length - faces.length}
        </span>
      )}
    </div>
  )
}
