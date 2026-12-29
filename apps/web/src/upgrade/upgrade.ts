import { api, RequestError, sendChecked, UPGRADE_CHECK_MS } from '@juben/contract'
import type { Upgrade } from '@juben/contract'
import { compareVersions, UPGRADE_MARK, UPGRADE_PACKAGE_PATH } from '@juben/shell'
import { useQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import { call, queryClient } from '@/lib/api.ts'
import { plume, viaShell } from '@/lib/plume.ts'

const KEY = ['upgrade']

/** 主机的版本和放在主机上的升级包。隔一会儿问一次，别人放了升级包、主机升级了，这里都能知道。 */
export const useUpgrade = ({ every = UPGRADE_CHECK_MS } = {}) =>
  useQuery({
    queryKey: KEY,
    queryFn: () => call(api.upgrade),
    refetchInterval: every,
    // 等主机升级时常常会切到别的窗口去。
    refetchIntervalInBackground: true,
  })

/** 这台电脑上的应用比主机那一版旧，主机上又有给它的安装包。主机自己的应用跟着主机一起升。 */
export function isAppOutdated({ version, package: pack }: Upgrade): boolean {
  if (!plume || plume.isHost || pack?.version !== version || compareVersions(plume.version, version) >= 0) return false
  const installer = pack.installers.find(({ target }) => target === plume!.target)
  return installer !== undefined && installer.shell !== plume.shell
}

type Step =
  /** 等主机换成新版。from 是原来的版本。 */
  | { t: 'host'; from: string }
  /** 这台电脑正在取安装包，done 到 1 时开始安装。 */
  | { t: 'here'; done: number }
  | { t: 'failed'; reason: string }

/** 点了升级以后进行到哪一步。只有点的那个窗口有，其他人照常用。 */
export const useStep = create<{ step: Step | null }>(() => ({ step: null }))
export const setStep = (step: Step | null) => useStep.setState({ step })

export async function upgradeHost({ version }: Upgrade): Promise<void> {
  const next = await call(api.installUpgrade)
  // 先前问的可能晚到，里面还是上次没装成的原因。
  await queryClient.cancelQueries({ queryKey: KEY })
  queryClient.setQueryData(KEY, next)
  setStep({ t: 'host', from: version })
}

/** 装好以后应用会自己关上再打开，所以只需要管没装成的情况。 */
export function upgradeApp(): void {
  setStep({ t: 'here', done: 0 })
  viaShell(plume!.upgrade((done) => setStep({ t: 'here', done }))).catch((error: Error) =>
    setStep({ t: 'failed', reason: error.message }),
  )
}

/** 把升级包传到主机。有两百多 MB，要显示进度，fetch 做不到，所以用 XHR。 */
export async function uploadPackage(
  file: File,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<void> {
  // 拖错了马上就说，不用等传完。
  const mark = await file
    .slice(0, UPGRADE_MARK.length)
    .text()
    .catch(() => '')
  if (mark !== UPGRADE_MARK) {
    throw new RequestError('invalid', '这不是升级包。升级包的文件名是 Plume-版本号.upgrade，不是安装包。')
  }
  const send = (path: string) =>
    new Promise<Response>((done, fail) => {
      const xhr = new XMLHttpRequest()
      xhr.upload.onprogress = ({ loaded, total }) => onProgress(loaded / total)
      xhr.onload = () => done(new Response(xhr.responseText, { status: xhr.status }))
      xhr.onerror = xhr.onabort = () => fail(new Error('没有传完'))
      signal.addEventListener('abort', () => xhr.abort())
      xhr.open('POST', path)
      xhr.send(file)
    })
  await sendChecked(send, UPGRADE_PACKAGE_PATH)
}
