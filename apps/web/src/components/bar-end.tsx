import { Moon02Icon, Settings02Icon, Sun03Icon } from '@hugeicons/core-free-icons'
import { Link, useRoute } from 'wouter'
import { useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume, viaShell } from '@/lib/plume.ts'
import { useIsDark, usePreferences } from '@/lib/preferences.ts'
import { UpgradeButton } from '@/upgrade/button.tsx'
import { Avatar } from './avatar.tsx'
import { Button } from './ui/button.tsx'
import { Icon } from './ui/icon.tsx'
import { Menu, MenuCheck, MenuItem, MenuLabel, MenuSeparator } from './ui/menu.tsx'

/** 导航栏最右边的几样：有新版时的更新按钮、外观、设置、自己的头像。 */
export const BarEnd = () => (
  <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
    <UpgradeButton />
    <ThemeButton />
    <SettingsLink />
    <UserMenu />
  </div>
)

const ROUND = 'size-10 rounded-full bg-glass hover:bg-secondary/60'

/** 一点就在深浅之间换，图标是点了以后的样子。 */
function ThemeButton() {
  const isDark = useIsDark()
  const label = isDark ? '切换到浅色' : '切换到深色'
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className={cn(ROUND, 'text-muted-foreground hover:text-foreground')}
      onClick={() => usePreferences.setState({ theme: isDark ? 'light' : 'dark' })}
    >
      <Icon icon={isDark ? Sun03Icon : Moon02Icon} size={18} stroke={1.5} />
    </Button>
  )
}

function SettingsLink() {
  const [isOpen] = useRoute('/settings/*?')
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className={cn(ROUND, isOpen ? 'ring-1 ring-border' : 'text-muted-foreground hover:text-foreground')}
    >
      <Link href="/settings" aria-label="设置" title="设置">
        <Icon icon={Settings02Icon} size={18} stroke={1.5} />
      </Link>
    </Button>
  )
}

const THEMES = { system: '跟随系统', light: '浅色', dark: '深色' } as const

function UserMenu() {
  const { user, teamName } = useSignedIn()
  const theme = usePreferences((state) => state.theme)
  const { run } = useAction()
  return (
    <Menu
      trigger={
        <button
          type="button"
          aria-label={`${user.name}，外观设置`}
          className="grid size-10 place-items-center rounded-full"
        >
          <Avatar person={user} />
        </button>
      }
    >
      <MenuLabel>
        {user.name} · 团队「{teamName}」
      </MenuLabel>
      <MenuSeparator />
      <MenuLabel>外观</MenuLabel>
      {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((name) => (
        <MenuCheck key={name} checked={theme === name} onCheckedChange={() => usePreferences.setState({ theme: name })}>
          {THEMES[name]}
        </MenuCheck>
      ))}
      {plume && (
        <>
          <MenuSeparator />
          <MenuItem onSelect={() => run(() => viaShell(plume!.chooseAgain()))}>重新选择这台电脑的用途…</MenuItem>
        </>
      )}
    </Menu>
  )
}
