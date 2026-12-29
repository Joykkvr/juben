import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { Link, useRoute } from 'wouter'
import { useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatMoment, formatTitles } from '@/lib/format.ts'
import { useHostStatus } from '@/lib/host.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume, viaShell } from '@/lib/plume.ts'
import { usePreferences } from '@/lib/preferences.ts'
import { isHalfDone, isOutdated, reloadFor } from '@/lib/version.ts'
import { UpgradeButton } from '@/upgrade/button.tsx'
import { useUpgrade } from '@/upgrade/upgrade.ts'
import { Avatar } from './avatar.tsx'
import { Wordmark } from './brand.tsx'
import { Menu, MenuCheck, MenuItem, MenuLabel, MenuSeparator } from './ui/menu.tsx'

const THEMES = { system: '跟随系统', light: '浅色', dark: '深色' } as const

export function UserMenu() {
  const { user } = useSignedIn()
  const theme = usePreferences((state) => state.theme)
  const { run } = useAction()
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
      <MenuSeparator />
      {plume && <MenuItem onSelect={() => run(() => viaShell(plume!.chooseAgain()))}>重新选择这台电脑的用途…</MenuItem>}
      <MenuLabel>Plume {__APP_VERSION__}</MenuLabel>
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

/** 主机升级以后，这里的页面也换成新的。剧本页要先看内容存好没有，由它自己决定。 */
function useFreshPage(): void {
  const { data, dataUpdatedAt } = useUpgrade()
  const version = data?.version
  useEffect(() => {
    if (version !== undefined && isOutdated(version) && !isHalfDone()) reloadFor(version)
  }, [version, dataUpdatedAt])
}

/** 备份没有做成、备份时发现有剧本坏了，管理员除了剧本页，在每一页都看得到。「主机」页上写得更全，不用再说一遍。 */
function BackupNotice() {
  const { data } = useHostStatus(60_000)
  const [isHostPage] = useRoute('/host')
  if (!data || isHostPage) return null
  const { failure, last } = data.backup
  const damaged = last?.damagedScripts ?? []
  if (!failure && damaged.length === 0) return null
  return (
    <p role="status" className="shrink-0 border-b bg-panel px-4 py-2 text-[13px] wrap-anywhere">
      {failure ? (
        <>
          <span className="text-destructive">备份没有做成：{failure.reason}</span>
          {last ? `最近一次做成是${formatMoment(last.at)}。` : '到现在一次都没有做成。'}
        </>
      ) : (
        <span className="text-destructive">{formatTitles(damaged)}的内容坏了，打不开。</span>
      )}
      <Link href="/host" className="ml-1 underline">
        去看看
      </Link>
    </p>
  )
}

/** 除剧本页以外共用的外框。剧本页自己排版，不用它。 */
export function Shell({ title, actions, children }: ShellProps) {
  const { user, teamName } = useSignedIn()
  useFreshPage()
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
          <>
            <NavLink href="/members" pattern="/members">
              成员
            </NavLink>
            <NavLink href="/host" pattern="/host">
              主机
            </NavLink>
            <NavLink href="/upgrade" pattern="/upgrade">
              升级
            </NavLink>
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          <UpgradeButton />
          <UserMenu />
        </div>
      </header>
      {user.role === 'admin' && <BackupNotice />}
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
