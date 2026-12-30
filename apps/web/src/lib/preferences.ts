import type { FieldKind } from '@juben/script'
import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface Preferences {
  theme: 'system' | 'light' | 'dark'
  /** 分镜表里手动开关过的列。 */
  columns: Partial<Record<FieldKind, boolean>>
}

/** 只影响自己这台电脑的设置。 */
export const usePreferences = create(
  persist<Preferences>(() => ({ theme: 'system', columns: {} }), { name: 'juben:preferences' }),
)

const applyTheme = ({ theme }: Preferences) => {
  document.documentElement.dataset.theme = theme
}
applyTheme(usePreferences.getState())
usePreferences.subscribe(applyTheme)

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
