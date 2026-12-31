import type { ShellBridge } from '@juben/shell'
import type { Page } from '@playwright/test'

/** 让页面以为自己在 Plume 应用里。叫外壳做的事都记在 window.asked 里，更新由测试决定进度和结果。不写 isNew 就是旧的应用。 */
export const pretendApp = (page: Page, about: Partial<ShellBridge> = {}, { isNew = false } = {}) =>
  page.addInitScript(
    ({ about, isNew }) => {
      const asked: string[] = []
      let isOpenAtLogin = false
      const plume: ShellBridge = {
        target: 'darwin-arm64',
        version: '0.0.1',
        shell: 'old',
        isHost: false,
        upgrade: (onProgress) => new Promise((_done, fail) => Object.assign(window, { onProgress, fail })),
        join: (link) => Promise.resolve(void asked.push(link)),
        chooseAgain: () => Promise.resolve(void asked.push('重新选择')),
        chooseBackupPlace: () => Promise.resolve(void asked.push('换备份位置')),
        ...(isNew && {
          openAtLogin: {
            isOn: () => Promise.resolve(isOpenAtLogin),
            turn: (isOn) => Promise.resolve(void (isOpenAtLogin = isOn)),
          },
        }),
        ...about,
      }
      Object.assign(window, { plume, asked })
    },
    { about, isNew },
  )
