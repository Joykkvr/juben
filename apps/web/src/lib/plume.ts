import { RequestError } from '@juben/contract'
import type { ShellBridge } from '@juben/shell'

declare global {
  interface Window {
    plume?: ShellBridge
  }
}

/** 在 Plume 应用里打开时才有，用浏览器打开时没有。 */
export const plume = window.plume

/** 叫外壳做一件事。它说的原因可以直接给用户看。 */
export const viaShell = <T>(work: Promise<T>): Promise<T> =>
  work.catch((error: Error) => {
    throw new RequestError('internal', error.message)
  })
