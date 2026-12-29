import type { Upgrade } from '@juben/contract'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Progress } from '@/components/ui/progress.tsx'
import { useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { askToUpgradeHost } from './button.tsx'
import { uploadPackage, useUpgrade } from './upgrade.ts'

const explain = ({ status, package: pack, reason }: Upgrade): string => {
  switch (status) {
    case 'current':
      return pack ? '已经是最新的。' : '有新版时，把升级包放到下面。'
    case 'ready':
      return `新版 ${pack!.version} 放好了，可以升级。`
    case 'blocked':
      return `新版 ${pack!.version} 放好了，但是主机自己装不了：${reason}`
    case 'installing':
      return `正在换成 ${pack!.version}…`
  }
}

/** 管理员在这里把新版放到主机上，然后升级。 */
export function UpgradePage() {
  const upgrade = useUpgrade()
  return (
    <Shell title="升级">
      <ListState query={upgrade} isEmpty={false} empty={null}>
        {upgrade.data && <Current upgrade={upgrade.data} />}
        <DropZone />
        <p className="mt-6 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
          大部分新版只要升级主机，其他人的窗口会自动换成新的。应用本身也有变化时，用 Plume
          应用的人会在头像旁边看到「升级这台电脑」，点一下就从主机取安装包装好。
        </p>
      </ListState>
    </Shell>
  )
}

function Current({ upgrade }: { upgrade: Upgrade }) {
  const { version, status, reason } = upgrade
  return (
    <section className="flex items-center gap-4 rounded-lg border bg-card px-4 py-4">
      <div className="grid min-w-0 flex-1 gap-1">
        <h2 className="font-medium">主机现在是 {version}</h2>
        <p className="text-[13px] text-muted-foreground">{explain(upgrade)}</p>
        {status === 'ready' && reason && <p className="text-[13px] text-destructive">上次没有升级成：{reason}</p>}
      </div>
      {status === 'ready' && (
        <Button variant="primary" onClick={() => askToUpgradeHost(upgrade)}>
          升级
        </Button>
      )}
    </section>
  )
}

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
        toast.success('升级包放好了')
      } finally {
        uploading.current = null
        setDone(null)
      }
    })
  }
  return (
    <section
      aria-label="放升级包"
      className={cn(
        'mt-4 grid min-h-44 place-content-center justify-items-center gap-3 rounded-lg border border-dashed border-input p-6 text-center',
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
          <p>把升级包拖到这里</p>
          <Button onClick={() => picker.current!.click()}>选择文件</Button>
          <input
            ref={picker}
            type="file"
            accept=".upgrade"
            aria-label="升级包"
            className="hidden"
            onChange={(event) => {
              upload(event.target.files?.[0])
              // 清掉才能再选同一个文件。
              event.target.value = ''
            }}
          />
          <p className="text-[13px] text-muted-foreground">放好以后不会马上升级，要再点一次「升级」。</p>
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
