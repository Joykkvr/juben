import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface Preferences {
  theme: 'system' | 'light' | 'dark'
}

/** 只影响自己这台电脑的设置。 */
export const usePreferences = create(persist<Preferences>(() => ({ theme: 'system' }), { name: 'juben:preferences' }))

const applyTheme = ({ theme }: Preferences) => {
  document.documentElement.dataset.theme = theme
}
applyTheme(usePreferences.getState())
usePreferences.subscribe(applyTheme)
