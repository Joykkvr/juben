import { ArrowUp02Icon } from '@hugeicons/core-free-icons'
import type { Upgrade } from '@juben/contract'
import { Link } from 'wouter'
import { ask } from '@/components/ask.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { cn } from '@/lib/cn.ts'
import { UPDATES_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume } from '@/lib/plume.ts'
import { downloadOf, isAppOutdated, newestOf, upgradeApp, upgradeHost, useUpgrade } from './upgrade.ts'

/** 这一版改了什么。管理员自己放的更新包里没有写。 */
export const Notes = ({ notes }: { notes: string[] }) =>
  notes.length > 0 && (
    <ul className="grid list-disc gap-1 pl-4.5 leading-relaxed wrap-anywhere">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  )

export function askToUpgradeHost(upgrade: Upgrade): void {
  const { version, notes, isOnHost } = newestOf(upgrade)!
  const start = isOnHost ? '大约一分钟。' : '先在后台从 GitHub 下载，这时候照常用；下好了自动换上，换的时候大约一分钟。'
  ask({
    title: `更新到 ${version}？`,
    description: (
      <div className="grid gap-3">
        <Notes notes={notes} />
        <p>
          {start}
          {plume?.isHost && '准备好以后，这个应用会自己关上再打开。'}
          主机重新启动时大家会断开一会儿，随后自动接上，写的内容都会留着。
        </p>
      </div>
    ),
    action: '更新',
    onSubmit: () => upgradeHost(upgrade),
  })
}

export const askToUpgradeApp = () =>
  ask({
    title: '更新这台电脑上的 Plume？',
    description: '大约一分钟。装好以后，这个应用会自己关上再打开。',
    action: '更新',
    onSubmit: () => Promise.resolve(upgradeApp()),
  })

/** 和 Atelier 的更新按钮一个样子。 */
const PILL =
  'mr-1 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-primary/45 bg-primary/15 px-3 text-xs whitespace-nowrap text-primary tabular-nums hover:bg-primary/25'

/** 有新版可以装时才出现。主机由管理员来更新，其他人只更新自己电脑上的应用。剧本页窗口窄时只留箭头。 */
export function UpgradeButton({ isCrowded }: { isCrowded: boolean }) {
  const { role } = useSignedIn().user
  const { data } = useUpgrade()
  if (!data) return null
  const className = cn(PILL, isCrowded && 'max-xl:px-2.5')
  const face = (text: string) => (
    <>
      <Icon icon={ArrowUp02Icon} size={14} stroke={1.75} />
      <span className={cn(isCrowded && 'max-xl:hidden')}>{text}</span>
    </>
  )
  const done = downloadOf(data)
  if (done !== null) {
    const percent = `${Math.floor(done * 100)}%`
    const label = `正在下载新版 ${percent}`
    return (
      <Link href={UPDATES_HREF} aria-label={label} title={label} className={className} data-upgrade>
        {face(percent)}
      </Link>
    )
  }
  const newest = role === 'admin' && newestOf(data)
  if (!newest && !isAppOutdated(data)) return null
  const label = newest ? `更新到 ${newest.version}` : '更新这台电脑'
  const onClick = () => (newest ? askToUpgradeHost(data) : askToUpgradeApp())
  return (
    <button type="button" aria-label={label} title={label} className={className} data-upgrade onClick={onClick}>
      {face('更新')}
    </button>
  )
}
