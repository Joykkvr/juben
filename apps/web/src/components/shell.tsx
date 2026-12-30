import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { Link, useRoute } from 'wouter'
import { cn } from '@/lib/cn.ts'
import { formatMoment, formatTitles } from '@/lib/format.ts'
import { useHostStatus } from '@/lib/host.ts'
import { PREFERENCES_HREF, STORAGE_HREF } from '@/lib/hrefs.ts'
import { useSignedIn } from '@/lib/me.ts'
import { isHalfDone, isOutdated, reloadFor } from '@/lib/version.ts'
import { useUpgrade } from '@/upgrade/upgrade.ts'

interface ShellProps {
  title: ReactNode
  actions?: ReactNode
  children: ReactNode
}

/** 主机更新以后，这里的页面也换成新的。剧本页要先看内容存好没有，由它自己决定。 */
function useFreshPage(): void {
  const { data, dataUpdatedAt } = useUpgrade()
  const version = data?.version
  useEffect(() => {
    if (version !== undefined && isOutdated(version) && !isHalfDone()) reloadFor(version)
  }, [version, dataUpdatedAt])
}

/** 备份没有做成、备份时发现有剧本坏了，管理员除了剧本页，在每一页都看得到。「设置」页上写得更全，不用再说一遍。 */
function BackupNotice() {
  const { data } = useHostStatus(60_000)
  const [isToldHere] = useRoute(PREFERENCES_HREF)
  if (!data || isToldHere) return null
  const { failure, last } = data.backup
  const damaged = last?.damagedScripts ?? []
  if (!failure && damaged.length === 0) return null
  return (
    <p role="status" className="shrink-0 border-y bg-panel px-4 py-2 text-[13px] wrap-anywhere">
      {failure ? (
        <>
          <span className="text-destructive">备份没有做成：{failure.reason}</span>
          {last ? `最近一次做成是${formatMoment(last.at)}。` : '到现在一次都没有做成。'}
        </>
      ) : (
        <span className="text-destructive">{formatTitles(damaged)}的内容坏了，打不开。</span>
      )}
      <Link href={STORAGE_HREF} className="ml-1 underline">
        去看看
      </Link>
    </p>
  )
}

/** 除剧本页以外共用的：主机更新了换成新页面，备份出了问题提醒管理员。 */
export function Frame({ children }: { children: ReactNode }) {
  const { role } = useSignedIn().user
  useFreshPage()
  return (
    <>
      {role === 'admin' && <BackupNotice />}
      {children}
    </>
  )
}

/** 列表页的外框：标题和内容。 */
export const Shell = ({ title, actions, children }: ShellProps) => (
  <Frame>
    <main className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto max-w-5xl px-6 py-8">
        <div className="mb-6 flex min-h-9 flex-wrap items-center gap-3">
          <h1 className="flex min-w-0 items-center gap-2 text-xl font-semibold">{title}</h1>
          <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
        </div>
        {children}
      </div>
    </main>
  </Frame>
)

interface ListStateProps {
  query: { data?: unknown; isPending: boolean; isError: boolean; refetch: () => unknown }
  isEmpty: boolean
  empty: ReactNode
  children: ReactNode
}

/** 列表的几种情况：读取失败、正在打开、没有内容。以前读到过的，读取失败时也接着显示。 */
export function ListState({ query, isEmpty, empty, children }: ListStateProps) {
  const failure = query.isError && (
    <p className={cn('text-muted-foreground', query.data ? 'pb-4' : 'py-10')}>
      读取失败。
      <button type="button" className="underline" onClick={() => query.refetch()}>
        再试一次
      </button>
    </p>
  )
  if (failure && !query.data) return failure
  if (query.isPending) return <p className="py-10 text-muted-foreground">正在打开…</p>
  return (
    <>
      {failure}
      {isEmpty ? <div className="py-10 text-muted-foreground">{empty}</div> : children}
    </>
  )
}
