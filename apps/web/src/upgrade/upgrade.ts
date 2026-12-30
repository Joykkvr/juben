import { api, RequestError, sendChecked, UPGRADE_CHECK_MS } from '@juben/contract'
import type { Upgrade } from '@juben/contract'
import { compareVersions, UPGRADE_MARK, UPGRADE_PACKAGE_PATH } from '@juben/shell'
import { useQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import { call, callSlowly, queryClient } from '@/lib/api.ts'
import { plume, viaShell } from '@/lib/plume.ts'

const KEY = ['upgrade']

/** 主机的版本和放在主机上的更新包。隔一会儿问一次，别人放了更新包、主机更新了，这里都能知道。 */
export const useUpgrade = ({ every = UPGRADE_CHECK_MS } = {}) =>
  useQuery({
    queryKey: KEY,
    queryFn: () => call(api.upgrade),
    // 正在下载时问得勤一点，看得到下了多少。
    refetchInterval: ({ state }) => (state.data && downloadOf(state.data) !== null ? 1_000 : every),
    // 等主机更新时常常会切到别的窗口去。
    refetchIntervalInBackground: true,
  })

/** 主机正在从 GitHub 下载新版时，下了多少，从 0 到 1。 */
export const downloadOf = ({ news }: Upgrade): number | null => news?.done ?? null

/** 主机现在可以换成哪一版。还没有放在主机上的，要先从 GitHub 下载。 */
export function newestOf(upgrade: Upgrade): { version: string; notes: string[]; isOnHost: boolean } | null {
  const { status, package: pack, news } = upgrade
  if (status === 'installing' || downloadOf(upgrade) !== null) return null
  if (news?.release) return { ...news.release, isOnHost: false }
  return status === 'ready' ? { version: pack!.version, notes: [], isOnHost: true } : null
}

/** 这台电脑上的应用比主机那一版旧，主机上又有给它的安装包。主机自己的应用跟着主机一起更新。 */
export function isAppOutdated({ version, package: pack }: Upgrade): boolean {
  if (!plume || plume.isHost || pack?.version !== version || compareVersions(plume.version, version) >= 0) return false
  const installer = pack.installers.find(({ target }) => target === plume!.target)
  return installer !== undefined && installer.shell !== plume.shell
}

type Step =
  /** 等主机下载新版，下好了主机接着装。from 是主机原来的版本。这时候照常用，不盖住窗口。 */
  | { t: 'download'; from: string }
  /** 等主机换成新版。 */
  | { t: 'host'; from: string }
  /** 这台电脑正在取安装包，done 到 1 时开始安装。 */
  | { t: 'here'; done: number }
  | { t: 'failed'; reason: string }

/** 点了更新以后进行到哪一步。只有点的那个窗口有，其他人照常用。 */
export const useStep = create<{ step: Step | null }>(() => ({ step: null }))
export const setStep = (step: Step | null) => useStep.setState({ step })

/** 记下主机刚说的。先前问的可能晚到，里面还是以前的情况，所以先停掉。 */
async function remember(next: Upgrade): Promise<void> {
  await queryClient.cancelQueries({ queryKey: KEY })
  queryClient.setQueryData(KEY, next)
}

/** 请主机马上去 GitHub 看看有没有新版。 */
export const checkUpgrade = async (): Promise<void> => remember(await callSlowly(api.checkUpgrade))

export async function upgradeHost({ version }: Upgrade): Promise<void> {
  const next = await call(api.installUpgrade)
  await remember(next)
  setStep({ t: downloadOf(next) === null ? 'host' : 'download', from: version })
}

/** 装好以后应用会自己关上再打开，所以只需要管没装成的情况。 */
export function upgradeApp(): void {
  setStep({ t: 'here', done: 0 })
  viaShell(plume!.upgrade((done) => setStep({ t: 'here', done }))).catch((error: Error) =>
    setStep({ t: 'failed', reason: error.message }),
  )
}

/** 把更新包传到主机。有两百多 MB，要显示进度，fetch 做不到，所以用 XHR。 */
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
    throw new RequestError('invalid', '这不是更新包。更新包的文件名是 Plume-版本号.upgrade，不是安装包。')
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
