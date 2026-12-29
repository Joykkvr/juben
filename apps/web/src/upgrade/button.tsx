import { CircleArrowUp01Icon } from '@hugeicons/core-free-icons'
import type { Upgrade } from '@juben/contract'
import { ask } from '@/components/ask.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume } from '@/lib/plume.ts'
import { isAppOutdated, upgradeApp, upgradeHost, useUpgrade } from './upgrade.ts'

export const askToUpgradeHost = (upgrade: Upgrade) =>
  ask({
    title: `升级到 ${upgrade.package!.version}？`,
    description: `大约一分钟。${plume?.isHost ? '准备好以后，这个应用会自己关上再打开。' : ''}主机重新启动时大家会断开一会儿，随后自动接上，写的内容都会留着。`,
    action: '升级',
    onSubmit: () => upgradeHost(upgrade),
  })

const askToUpgradeApp = () =>
  ask({
    title: '升级这台电脑上的 Plume？',
    description: '大约一分钟。装好以后，这个应用会自己关上再打开。',
    action: '升级',
    onSubmit: () => Promise.resolve(upgradeApp()),
  })

/** 有新版可以装时，出现在头像旁边。主机由管理员来升，其他人只升自己电脑上的应用。 */
export function UpgradeButton({ isCompact = false }: { isCompact?: boolean }) {
  const { role } = useSignedIn().user
  const { data } = useUpgrade()
  if (!data) return null
  const [label, onClick] =
    role === 'admin' && data.status === 'ready'
      ? [`升级到 ${data.package!.version}`, () => askToUpgradeHost(data)]
      : isAppOutdated(data)
        ? ['升级这台电脑', askToUpgradeApp]
        : []
  if (!label) return null
  return (
    <Button size="sm" aria-label={label} title={label} onClick={onClick} className="text-primary">
      <Icon icon={CircleArrowUp01Icon} />
      <span className={cn(isCompact && 'max-xl:hidden')}>{isCompact ? '升级' : label}</span>
    </Button>
  )
}
