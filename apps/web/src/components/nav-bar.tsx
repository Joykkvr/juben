import { ClapperboardIcon, Delete02Icon, Folder02Icon, UserGroupIcon } from '@hugeicons/core-free-icons'
import { useLayoutEffect, useRef } from 'react'
import { Link, useLocation } from 'wouter'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { BarEnd } from './bar-end.tsx'
import { Brand } from './brand.tsx'
import { Icon } from './ui/icon.tsx'

/**
 * 最上面的导航栏，样子和 Atelier 的一样：左边标志，中间几个大页面，右边外观、设置和自己。
 * 每一页都有，只画一份，换页时选中的底才能滑过去。
 */
export function NavBar() {
  const { role } = useSignedIn().user
  const [path] = useLocation()
  const tabs = [
    { href: '/', label: '项目', icon: Folder02Icon },
    { href: '/works', label: '成品', icon: ClapperboardIcon },
    ...(role === 'viewer' ? [] : [{ href: '/trash', label: '回收站', icon: Delete02Icon }]),
    ...(role === 'admin' ? [{ href: '/members', label: '团队', icon: UserGroupIcon }] : []),
  ]
  // 剧本在项目里面，打开了也还是「项目」。
  const open = /^\/(projects|scripts)\//.test(path) ? '/' : path
  const list = useRef<HTMLElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const tab = list.current!.querySelector<HTMLElement>('[aria-current]')
    if (!tab) return
    // 手机上一行放不下的话，亮着的这一项可能在看不见的地方。
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const watcher = new ResizeObserver(() => {
      pill.current!.style.left = `${tab.offsetLeft}px`
      pill.current!.style.width = `${tab.offsetWidth}px`
    })
    watcher.observe(list.current!)
    return () => watcher.disconnect()
  }, [open, tabs.length])
  return (
    <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 md:h-20 md:grid-cols-[auto_minmax(0,1fr)_auto] md:px-4 md:py-0 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-4 lg:px-8">
      <Link href="/" className="justify-self-start rounded-sm">
        <Brand />
      </Link>
      {/* 留一圈空，不然键盘选中的框会被切掉。 */}
      <nav
        ref={list}
        aria-label="主导航"
        className="relative order-last col-span-2 flex min-w-0 items-center justify-center-safe gap-1 overflow-x-auto p-1 [scrollbar-width:none] md:order-none md:col-span-1 lg:gap-3"
      >
        {tabs.some(({ href }) => href === open) && (
          <span
            ref={pill}
            data-pill
            className="nav-pill absolute inset-y-1 rounded-full motion-safe:transition-[left,width] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.22,1,.36,1)]"
          />
        )}
        {tabs.map(({ href, label, icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === open ? 'page' : undefined}
            className={cn(
              'relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap transition-colors sm:px-3 md:h-10 md:gap-2 md:px-5 md:text-sm',
              href !== open && 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon icon={icon} size={18} stroke={1.5} />
            {label}
          </Link>
        ))}
      </nav>
      <BarEnd />
    </header>
  )
}
