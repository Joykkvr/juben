import type { Upgrade } from '@juben/contract'
import { RELEASES_URL } from '@juben/shell'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { SettingsShell } from '@/components/settings-shell.tsx'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Progress } from '@/components/ui/progress.tsx'
import { useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatMoment } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import { plume } from '@/lib/plume.ts'
import { askToUpgradeApp, askToUpgradeHost, Notes } from './button.tsx'
import { checkUpgrade, downloadOf, isAppOutdated, newestOf, uploadPackage, useUpgrade } from './upgrade.ts'

/** 主机和这台电脑上的应用各是哪一版。管理员在这里更新主机。 */
export function VersionPage() {
  const upgrade = useUpgrade()
  const isAdmin = useSignedIn().user.role === 'admin'
  return (
    <SettingsShell title="版本">
      <ListState query={upgrade} isEmpty={false} empty={null}>
        {upgrade.data && (
          <div className="grid gap-4">
            {isAdmin ? (
              <HostUpgrade upgrade={upgrade.data} />
            ) : (
              <Version title={`主机现在是 ${upgrade.data.version}`}>
                <p>由管理员来更新。更新以后，这个窗口会自己换成新的。</p>
              </Version>
            )}
            {/* 主机那台电脑上的应用跟着主机一起更新，不用单独说。 */}
            {plume && !plume.isHost && <AppUpgrade isOutdated={isAppOutdated(upgrade.data)} />}
          </div>
        )}
        {isAdmin && (
          <>
            <p className="mt-4 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
              大部分新版只要更新主机，其他人的窗口会自动换成新的。应用本身也有变化时，用 Plume
              应用的人会在头像旁边看到「更新」，点一下就从主机取安装包装好。
            </p>
            <Manual />
          </>
        )}
      </ListState>
    </SettingsShell>
  )
}

interface VersionProps {
  title: string
  /** 右边的按钮。 */
  actions?: ReactNode
  children: ReactNode
}

const Version = ({ title, actions, children }: VersionProps) => (
  <section className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-lg border bg-card px-4 py-4">
    <div className="grid min-w-60 flex-1 gap-1.5 text-[13px] text-muted-foreground wrap-anywhere">
      <h2 className="text-sm font-medium text-foreground">{title}</h2>
      {children}
    </div>
    <div className="flex gap-2">{actions}</div>
  </section>
)

/** 主机现在的情况，一句话。 */
function explain(upgrade: Upgrade): string | null {
  const { status, package: pack, reason, news } = upgrade
  if (downloadOf(upgrade) !== null) {
    return `正在从 GitHub 下载 ${news!.release!.version}，下好了自动换上。这时候照常用。`
  }
  if (status === 'installing') return `正在换成 ${pack!.version}…`
  const newest = newestOf(upgrade)
  if (newest) return newest.isOnHost ? `新版 ${newest.version} 放好了，可以更新。` : `有新版 ${newest.version}。`
  if (status === 'blocked') return `新版 ${pack!.version} 放好了，但是主机自己装不了：${reason}`
  if (!news) return '主机不是用 Plume 应用打开的，要在主机那台电脑上手动换成新版。'
  if (news.checkedAt) return `已经是最新的，${formatMoment(news.checkedAt)} 看过。`
  return news.failure ? null : '正在看有没有新版…'
}

function HostUpgrade({ upgrade }: { upgrade: Upgrade }) {
  const { version, status, reason, news } = upgrade
  const checking = useAction()
  const done = downloadOf(upgrade)
  const newest = newestOf(upgrade)
  const isBusy = done !== null || status === 'installing'
  return (
    <Version
      title={`主机现在是 ${version}`}
      actions={
        <>
          {news && !isBusy && (
            <Button disabled={checking.isPending} onClick={() => checking.run(checkUpgrade)}>
              {checking.isPending ? '正在检查…' : '检查新版'}
            </Button>
          )}
          {newest && (
            <Button variant="primary" onClick={() => askToUpgradeHost(upgrade)}>
              更新
            </Button>
          )}
        </>
      }
    >
      <p>{explain(upgrade)}</p>
      {newest && <Notes notes={newest.notes} />}
      {done !== null && <Progress label="下载进度" done={done} />}
      {!isBusy && news?.failure && <p className="text-destructive">检查新版没有成功：{news.failure}。</p>}
      {!isBusy && status !== 'blocked' && reason && <p className="text-destructive">上次没有更新成：{reason}</p>}
    </Version>
  )
}

const AppUpgrade = ({ isOutdated }: { isOutdated: boolean }) => (
  <Version
    title={`这台电脑上的应用是 ${plume!.version}`}
    actions={
      isOutdated && (
        <Button variant="primary" onClick={askToUpgradeApp}>
          更新这台电脑
        </Button>
      )
    }
  >
    <p>{isOutdated ? '主机上有新的，点一下就装好。' : '现在不用更新。要更新时，头像旁边会出现「更新」。'}</p>
  </Version>
)

/** 主机连不上 GitHub 时，管理员自己把更新包放上去。 */
const Manual = () => (
  <details className="mt-6 text-[13px]">
    <summary className="w-fit cursor-pointer">自己放更新包</summary>
    <p className="mt-2 max-w-prose leading-relaxed text-muted-foreground">
      主机连不上 GitHub 时用。在能上网的电脑上打开
      <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="mx-0.5 underline">
        下载页
      </a>
      ，下载 Plume-版本号.upgrade，再放到这里。
    </p>
    <DropZone />
  </details>
)

function DropZone() {
  const { run } = useAction()
  const [done, setDone] = useState<number | null>(null)
  const [isOver, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const uploading = useRef<AbortController>(null)
  useEffect(() => () => uploading.current?.abort(), [])

  const upload = (file: File | undefined) => {
    if (!file || uploading.current) return
    const controller = new AbortController()
    uploading.current = controller
    setDone(0)
    run(async () => {
      try {
        await uploadPackage(file, setDone, controller.signal)
        toast.success('更新包放好了')
      } finally {
        uploading.current = null
        setDone(null)
      }
    })
  }
  return (
    <section
      aria-label="放更新包"
      className={cn(
        'mt-3 grid min-h-44 place-content-center justify-items-center gap-3 rounded-lg border border-dashed border-input p-6 text-center',
        isOver && 'border-primary bg-secondary',
      )}
      onDragOver={() => setOver(true)}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false)
        upload(event.dataTransfer.files[0])
      }}
    >
      {done === null ? (
        <>
          <p>把更新包拖到这里</p>
          <Button onClick={() => picker.current!.click()}>选择文件</Button>
          <input
            ref={picker}
            type="file"
            accept=".upgrade"
            aria-label="更新包"
            className="hidden"
            onChange={(event) => {
              upload(event.target.files?.[0])
              // 清掉才能再选同一个文件。
              event.target.value = ''
            }}
          />
          <p className="text-[13px] text-muted-foreground">放好以后不会马上更新，要再点一次「更新」。</p>
        </>
      ) : (
        <>
          <p>{done < 1 ? '正在放到主机上…' : '正在检查…'}</p>
          <Progress label="上传进度" done={done} />
        </>
      )}
    </section>
  )
}
