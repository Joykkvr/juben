import type { FieldKind } from '@juben/script'
import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { applyAccent, DEFAULT_ACCENT, themesOf } from './accent.ts'
import type { Accent, AccentTheme } from './accent.ts'

interface Preferences {
  theme: 'system' | 'light' | 'dark'
  /** 供应商的图标只用一种颜色，还是用各家自己的颜色。 */
  brandIcons: 'mono' | 'color'
  /** 选中的主题色。 */
  accent: string
  /** 改过的和自己加的主题色。没有改过的自带主题不在里面。 */
  accents: AccentTheme[]
  /** 分镜表里手动开关过的列。 */
  columns: Partial<Record<FieldKind, boolean>>
}

/** 只影响自己这台电脑的设置。 */
export const usePreferences = create(
  persist<Preferences>(
    () => ({ theme: 'system', brandIcons: 'mono', accent: DEFAULT_ACCENT, accents: [], columns: {} }),
    { name: 'juben:preferences' },
  ),
)

/** 现在用的主题色。 */
export const accentOf = ({ accent, accents }: Pick<Preferences, 'accent' | 'accents'>): AccentTheme => {
  const themes = themesOf(accents)
  return themes.find(({ id }) => id === accent) ?? themes[0]!
}

/** 正在改、还没有保存的颜色。 */
let draft: Accent | null = null
const apply = (preferences: Preferences) => {
  document.documentElement.dataset.theme = preferences.theme
  applyAccent(draft ?? accentOf(preferences))
}
apply(usePreferences.getState())
usePreferences.subscribe(apply)

/** 先看看这个颜色的样子，不存。null 表示回到存着的。 */
export function previewAccent(accent: Accent | null): void {
  draft = accent
  apply(usePreferences.getState())
}

const systemDark = matchMedia('(prefers-color-scheme: dark)')
const onSystemChange = (notify: () => void) => {
  systemDark.addEventListener('change', notify)
  return () => systemDark.removeEventListener('change', notify)
}

/** 现在看到的是不是深色。没有选过时跟着系统。 */
export function useIsDark(): boolean {
  const theme = usePreferences((state) => state.theme)
  const isSystemDark = useSyncExternalStore(onSystemChange, () => systemDark.matches)
  return theme === 'system' ? isSystemDark : theme === 'dark'
}
