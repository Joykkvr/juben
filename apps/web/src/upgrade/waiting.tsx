import * as Primitive from '@radix-ui/react-dialog'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Notice } from '@/components/notice.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Progress } from '@/components/ui/progress.tsx'
import { plume } from '@/lib/plume.ts'
import { downloadOf, setStep, useStep, useUpgrade } from './upgrade.ts'

/** 主机平常一分钟内就回来了。过了这么久还没有，就请人去看看。 */
const PATIENCE_MS = 3 * 60_000
/** 主机换好以后页面会自己刷新。没有刷新就是还有内容要先处理，把页面还给用户。 */
const RELOAD_MS = 5000

/** 点了更新以后等到换好或者失败。除了还在下载的时候，都盖住整个窗口。放在页面最外层一次。 */
export function UpgradeProgress() {
  const step = useStep((state) => state.step)
  if (!step) return null
  if (step.t === 'download') return <WaitForDownload from={step.from} />
  return (
    <Primitive.Root open>
      <Primitive.Portal>
        <Primitive.Content
          // 不是普通弹窗：开着它的时候，页面也可以自己刷新，见 isHalfDone。
          role="alertdialog"
          aria-describedby={undefined}
          className="fixed inset-0 z-50 bg-background outline-none"
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          {step.t === 'host' && <WaitForHost from={step.from} />}
          {step.t === 'here' && (
            <Notice title={step.done < 1 ? '正在下载新版' : '正在安装'} Title={Primitive.Title}>
              <Progress label="下载进度" done={step.done} />
              <p className="text-muted-foreground">装好以后，这个应用会自己关上再打开。</p>
            </Notice>
          )}
          {step.t === 'failed' && (
            <Notice title="没有更新成" Title={Primitive.Title}>
              <p>{step.reason}</p>
              <p className="text-muted-foreground">现在还是原来的版本，可以接着用。</p>
              <Button variant="primary" onClick={() => setStep(null)}>
                知道了
              </Button>
            </Notice>
          )}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  )
}

/** 什么都不显示，进度在导航栏上。主机开始装了，才盖住窗口。 */
function WaitForDownload({ from }: { from: string }) {
  const { data } = useUpgrade()
  useEffect(() => {
    if (!data || downloadOf(data) !== null) return
    if (data.status === 'installing' || data.version !== from) return setStep({ t: 'host', from })
    // 可能正在写别的，留久一点。
    if (data.reason) toast.error(`没有更新成：${data.reason}`, { duration: 15_000 })
    setStep(null)
  }, [data, from])
  return null
}

function WaitForHost({ from }: { from: string }) {
  const { data } = useUpgrade({ every: 2000 })
  const [isLate, setLate] = useState(false)
  const isDone = data !== undefined && data.version !== from
  const reason = data?.reason

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE_MS)
    return () => clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (!isDone) return
    const timer = setTimeout(() => setStep(null), RELOAD_MS)
    return () => clearTimeout(timer)
  }, [isDone])
  useEffect(() => {
    if (reason) setStep({ t: 'failed', reason })
  }, [reason])

  if (isDone) return <Notice title={`已经更新到 ${data.version}`} Title={Primitive.Title} />
  return (
    <Notice title="正在更新主机" Title={Primitive.Title}>
      <p className="text-muted-foreground">
        {plume?.isHost ? '准备好以后，这个应用会自己关上再打开。' : '大约一分钟，好了以后这里会自动刷新。'}
      </p>
      {isLate && <p>比平时久。请到主机那台电脑上看看，Plume 有没有打开、有没有弹出提示。</p>}
    </Notice>
  )
}
