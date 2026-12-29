import type { ReactNode } from 'react'
import { Link, useRoute } from 'wouter'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { usePreferences } from '@/lib/preferences.ts'
import { Avatar } from './avatar.tsx'
import { Wordmark } from './brand.tsx'
import { Menu, MenuCheck, MenuLabel } from './ui/menu.tsx'

const THEMES = { system: '跟随系统', light: '浅色', dark: '深色' } as const

export function UserMenu() {
  const { user } = useSignedIn()
  const theme = usePreferences((state) => state.theme)
  return (
    <Menu
      trigger={
        <button type="button" aria-label={`${user.name}，外观设置`} className="rounded-full">
          <Avatar person={user} />
        </button>
      }
    >
      <MenuLabel>{user.name} · 外观</MenuLabel>
      {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((name) => (
        <MenuCheck key={name} checked={theme === name} onCheckedChange={() => usePreferences.setState({ theme: name })}>
          {THEMES[name]}
        </MenuCheck>
      ))}
    </Menu>
  )
}

function NavLink({ href, pattern, children }: { href: string; pattern: string; children: string }) {
  const [active] = useRoute(pattern)
  return (
    <Link
      href={href}
      className={cn(
        'rounded-md px-3 py-1.5 text-sm hover:bg-secondary',
        active ? 'font-medium' : 'text-muted-foreground',
      )}
    >
      {children}
    </Link>
  )
}

interface ShellProps {
  title: ReactNode
  actions?: ReactNode
  children: ReactNode
}

/** 首页、成员、回收站共用的外框。剧本页自己排版，不用它。 */
export function Shell({ title, actions, children }: ShellProps) {
  const { user, teamName } = useSignedIn()
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-13 shrink-0 items-center gap-1 border-b bg-panel px-4">
        <Wordmark />
        <span className="mr-3 max-w-60 truncate border-l pl-3 text-[13px] text-muted-foreground">{teamName}</span>
        <NavLink href="/" pattern="/">
          项目
        </NavLink>
        {user.role !== 'viewer' && (
          <NavLink href="/trash" pattern="/trash">
            回收站
          </NavLink>
        )}
        {user.role === 'admin' && (
          <NavLink href="/members" pattern="/members">
            成员
          </NavLink>
        )}
        <div className="ml-auto">
          <UserMenu />
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl px-6 py-8">
          <div className="mb-6 flex min-h-9 flex-wrap items-center gap-3">
            <h1 className="flex min-w-0 items-center gap-2 text-xl font-semibold">{title}</h1>
            <div className="ml-auto flex items-center gap-2">{actions}</div>
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}

interface ListStateProps {
  query: { data?: unknown; isPending: boolean; isError: boolean; refetch: () => unknown }
  isEmpty: boolean
  empty: ReactNode
  children: ReactNode
}

/** 列表的几种情况：读取失败、正在打开、没有内容。以前读到过的，读取失败时也接着显示。 */
export function ListState({ query, isEmpty, empty, children }: ListStateProps) {
  const failure = query.isError && (
    <p className={cn('text-muted-foreground', query.data ? 'pb-4' : 'py-10')}>
      读取失败。
      <button type="button" className="underline" onClick={() => query.refetch()}>
        再试一次
      </button>
    </p>
  )
  if (failure && !query.data) return failure
  if (query.isPending) return <p className="py-10 text-muted-foreground">正在打开…</p>
  return (
    <>
      {failure}
      {isEmpty ? <div className="py-10 text-muted-foreground">{empty}</div> : children}
    </>
  )
}
