import { ComputerIcon, InformationCircleIcon, QuillWrite01Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { cn } from '@/lib/cn.ts'
import { AI_HREF, HOST_HREF, VERSION_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { Shell } from './shell.tsx'
import { Icon } from './ui/icon.tsx'

const PAGES = [
  { href: HOST_HREF, label: '主机', icon: ComputerIcon, isAdminOnly: true },
  { href: AI_HREF, label: 'AI 写作', icon: QuillWrite01Icon, isAdminOnly: true },
  { href: VERSION_HREF, label: '版本', icon: InformationCircleIcon, isAdminOnly: false },
]

/** 「设置」里每一页共用的外框：左边选哪一页，窗口窄时在上面排成一行。 */
export function SettingsShell({ title, children }: { title: string; children: ReactNode }) {
  const { role } = useSignedIn().user
  const [path] = useLocation()
  return (
    <Shell
      title={title}
      aside={
        <nav aria-label="设置" className="flex gap-1 md:sticky md:top-8 md:w-36 md:shrink-0 md:flex-col md:self-start">
          {PAGES.filter(({ isAdminOnly }) => !isAdminOnly || role === 'admin').map(({ href, label, icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? 'page' : undefined}
              className={cn(
                'flex h-9 items-center gap-2 rounded-md px-3 whitespace-nowrap',
                path === href ? 'bg-secondary font-medium' : 'text-muted-foreground hover:bg-secondary',
              )}
            >
              <Icon icon={icon} />
              {label}
            </Link>
          ))}
        </nav>
      }
    >
      {children}
    </Shell>
  )
}
