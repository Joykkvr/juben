import type { FieldKind } from '@juben/script'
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
