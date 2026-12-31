import {
  Analytics01Icon,
  ArrowLeft02Icon,
  BotIcon,
  Key01Icon,
  Plug01Icon,
  QuillWrite01Icon,
  Route01Icon,
  ServerStack01Icon,
  Settings02Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { Frame } from '@/components/shell.tsx'
import { Help } from '@/components/ui/hint.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { cn } from '@/lib/cn.ts'
import { useHostStatus } from '@/lib/host.ts'
import * as hrefs from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume } from '@/lib/plume.ts'

interface Item {
  href: string
  label: string
  icon: IconSvgElement
  /** 编辑也能看。没有写的只有管理员能看。 */
  isForEditors?: boolean
}

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: '模型',
    items: [
      { href: hrefs.PROVIDERS_HREF, label: '供应商', icon: Key01Icon },
      { href: hrefs.ROUTES_HREF, label: '智能路由', icon: Route01Icon },
    ],
  },
  {
    label: '写作',
    items: [{ href: hrefs.GUIDE_HREF, label: '写作要求', icon: QuillWrite01Icon }],
  },
  {
    label: '观测',
    items: [
      { href: hrefs.USAGE_HREF, label: '用量', icon: Analytics01Icon, isForEditors: true },
      { href: hrefs.HOST_HREF, label: '主机', icon: ServerStack01Icon },
    ],
  },
  {
    label: '扩展',
    items: [
      { href: hrefs.AGENT_HREF, label: 'Agent 连接', icon: BotIcon },
      { href: hrefs.PLUGINS_HREF, label: '插件', icon: Plug01Icon },
    ],
  },
]

/** 进来以前在哪一页，点「返回创作」回到那里。 */
let lastPlace = '/'
export function useLastPlace(): void {
  const [path] = useLocation()
  const search = useSearch()
  useEffect(() => {
    if (!path.startsWith('/settings')) lastPlace = search ? `${path}?${search}` : path
  }, [path, search])
}

function NavItem({ href, label, icon, isOpen }: Item & { isOpen: boolean }) {
  const link = useRef<HTMLAnchorElement>(null)
  // 窗口窄时排成一行，放不下的要左右划才看得到。打开的那一项要露出来。
  useEffect(() => {
    if (isOpen) link.current!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [isOpen])
  return (
    <Link
      ref={link}
      href={href}
      aria-current={isOpen ? 'page' : undefined}
      className={cn(
        'flex h-[34px] shrink-0 items-center gap-2 rounded-md px-3 text-sm whitespace-nowrap',
        isOpen ? 'bg-popover font-medium' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
      )}
    >
      <span
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-sm',
          isOpen && 'bg-primary text-primary-foreground',
        )}
      >
        <Icon icon={icon} stroke={1.75} />
      </span>
      {label}
    </Link>
  )
}

/** 主机现在好不好，一直在左下角看得到。 */
function HostState() {
  const { data, isError } = useHostStatus(60_000)
  // 还没读到时先占着地方，不然读到以后下面的会挪一下。
  if (!data) return <div className="mb-1 h-7 max-md:hidden" />
  const isUp = !isError && data.addresses.length > 0
  return (
    <Link
      href={hrefs.HOST_HREF}
      className="mb-1 flex items-center gap-2 px-3 py-1.5 text-xs whitespace-nowrap text-muted-foreground hover:text-foreground max-md:hidden"
    >
      <span className={cn('size-1.5 shrink-0 rounded-full', isUp ? 'bg-success' : 'bg-destructive')} />
      主机 · {isUp ? '运行中' : '没有连上网络'}
    </Link>
  )
}

/** 「设置」这一页下面分的几段。 */
function Sections() {
  const { role } = useSignedIn().user
  const [hash, setHash] = useState(() => location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  const sections = [
    ['#appearance', '外观'],
    ...(role === 'admin' ? [['#storage', '存储']] : []),
    ['#profile', '个人'],
    ...(plume?.openAtLogin ? [['#computer', '这台电脑']] : []),
    ['#updates', '版本更新'],
  ] as const
  const open = sections.some(([id]) => id === hash) ? hash : '#appearance'
  return (
    <div className="flex shrink-0 gap-1 md:ml-5 md:flex-col md:border-l md:pl-3">
      {sections.map(([id, label]) => (
        <a
          key={id}
          href={id}
          aria-current={open === id ? 'location' : undefined}
          className={cn(
            'rounded-md px-3 py-2 text-xs whitespace-nowrap',
            open === id ? 'bg-popover' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
          )}
        >
          {label}
        </a>
      ))}
    </div>
  )
}

interface SettingsLayoutProps {
  /** 左边亮着的是哪一项。 */
  href: string
  /** 放在标题右边。 */
  actions?: ReactNode
  /** 标题旁边的问号里说的。 */
  help?: string
  /** 这一项下面的一页，例如「添加」。 */
  inner?: string
  children: ReactNode
}

/** 「设置」里每一页共用的外框，排法和 Atelier 的一样：左边选哪一页，右边是内容。窗口窄时左边的排到上面。 */
export function SettingsLayout({ href, actions, help, inner, children }: SettingsLayoutProps) {
  const { role } = useSignedIn().user
  const isAdmin = role === 'admin'
  const groups = GROUPS.map(({ label, items }) => ({
    label,
    items: items.filter(({ isForEditors }) => isAdmin || (isForEditors && role === 'editor')),
  })).filter(({ items }) => items.length > 0)
  const isPreferences = href === hrefs.PREFERENCES_HREF
  const group = groups.find(({ items }) => items.some((item) => item.href === href))
  const label = group?.items.find((item) => item.href === href)!.label ?? '设置'
  return (
    <Frame>
      <div className="console flex min-h-0 flex-1 flex-col bg-sidebar max-md:overflow-y-auto md:flex-row">
        <aside className="flex shrink-0 flex-col gap-6 p-4 max-md:border-b md:w-[220px] md:overflow-y-auto">
          <Link href={lastPlace} className="flex items-center gap-2 px-3 text-sm text-muted-foreground">
            <Icon icon={ArrowLeft02Icon} />
            返回创作
          </Link>
          <nav
            aria-label="设置"
            className="flex gap-2 max-md:-m-1 max-md:overflow-x-auto max-md:p-1 md:flex-1 md:flex-col md:gap-4.5"
          >
            {groups.map(({ label, items }) => (
              <div key={label} className="shrink-0">
                <p className="mb-2 px-3 text-xs text-subtle-foreground max-md:hidden">{label}</p>
                <div className="flex gap-1 md:flex-col">
                  {items.map((item) => (
                    <NavItem key={item.href} {...item} isOpen={item.href === href} />
                  ))}
                </div>
              </div>
            ))}
            <div className="flex shrink-0 gap-1 md:mt-auto md:flex-col">
              {isAdmin && <HostState />}
              <NavItem href={hrefs.PREFERENCES_HREF} label="设置" icon={Settings02Icon} isOpen={isPreferences} />
              {isPreferences && <Sections />}
            </div>
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col md:overflow-y-auto">
          <main className="console-panel m-2 flex-1 space-y-6 rounded-2xl border bg-panel p-4 md:p-6">
            <div className="flex min-h-9 flex-wrap items-center gap-x-1.5 gap-y-3 text-sm">
              {inner ? (
                <Link href={href} className="text-subtle-foreground hover:text-foreground">
                  {label} /
                </Link>
              ) : (
                group && <p className="text-subtle-foreground">{group.label} /</p>
              )}
              <h1 className="font-semibold">{inner ?? label}</h1>
              {help && <Help text={help} />}
              {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            {children}
          </main>
        </div>
      </div>
    </Frame>
  )
}
