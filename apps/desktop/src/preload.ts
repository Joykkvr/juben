import type { ShellBridge } from '@juben/shell'
import { contextBridge, ipcRenderer } from 'electron'
import type { LocalBridge, Screen } from './local/bridge.ts'

async function call<T>(name: string, ...args: unknown[]): Promise<T> {
  const { value, error } = (await ipcRenderer.invoke(name, ...args)) as { value: T; error?: string }
  if (error !== undefined) throw new Error(error)
  return value
}

// 自带页面和主机的页面共用这个文件，各自只拿到自己那几个功能。外壳收到时还会再核对一次是谁在叫。
if (location.protocol === 'plume:') {
  contextBridge.exposeInMainWorld('local', {
    isMac: process.platform === 'darwin',
    onScreen: (show) => {
      ipcRenderer.on('local:screen', (_event, screen: Screen) => show(screen))
      void call<Screen>('local:now').then(show)
    },
    pickPlace: () => call('local:pickPlace'),
    becomeHost: (directory) => call('local:becomeHost', directory),
    join: (text) => call('local:join', text),
    retry: () => call('local:retry'),
    moveTo: (address) => call('local:moveTo', address),
    chooseAgain: () => call('local:chooseAgain'),
    openLog: () => call('local:openLog'),
  } satisfies LocalBridge)
} else {
  const about = ipcRenderer.sendSync('plume:about') as Pick<ShellBridge, 'target' | 'version' | 'shell' | 'isHost'>
  contextBridge.exposeInMainWorld('plume', {
    ...about,
    upgrade: async (onProgress) => {
      const listener = (_event: unknown, done: number) => onProgress(done)
      ipcRenderer.on('plume:progress', listener)
      try {
        await call('plume:upgrade')
      } finally {
        ipcRenderer.off('plume:progress', listener)
      }
    },
    join: (link) => call('plume:join', link),
    chooseAgain: () => call('plume:chooseAgain'),
  } satisfies ShellBridge)
}
