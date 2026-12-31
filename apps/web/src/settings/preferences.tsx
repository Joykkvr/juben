import { useEffect } from 'react'
import { ListState } from '@/components/shell.tsx'
import { useHostStatus } from '@/lib/host.ts'
import { PREFERENCES_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume } from '@/lib/plume.ts'
import { useUpgrade } from '@/upgrade/upgrade.ts'
import { Appearance } from './appearance.tsx'
import { Computer } from './computer.tsx'
import { SettingsLayout } from './layout.tsx'
import { Profile } from './profile.tsx'
import { Storage } from './storage.tsx'
import { Updates } from './updates.tsx'

const REFRESH_MS = 5_000

/** 「设置」：外观、存储、个人、这台电脑、版本更新。前三段的排法和 Atelier 的一样。 */
export function PreferencesPage() {
  const isAdmin = useSignedIn().user.role === 'admin'
  const host = useHostStatus(REFRESH_MS, isAdmin)
  const upgrade = useUpgrade()
  const isReading = upgrade.isPending || (isAdmin && host.isPending)
  // 从别的页面直接点到其中一段。上面的读完以后才知道它在哪里。
  useEffect(() => {
    if (!isReading && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [isReading])
  return (
    <SettingsLayout href={PREFERENCES_HREF}>
      <div className="max-w-[880px] space-y-6">
        <Appearance />
        {isAdmin && (
          <ListState query={host} isEmpty={false} empty={null}>
            {host.data && <Storage status={host.data} />}
          </ListState>
        )}
        <Profile />
        {plume?.openAtLogin && <Computer />}
        <ListState query={upgrade} isEmpty={false} empty={null}>
          {upgrade.data && <Updates upgrade={upgrade.data} />}
        </ListState>
      </div>
    </SettingsLayout>
  )
}
