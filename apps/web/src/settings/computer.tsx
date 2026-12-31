import { useQuery } from '@tanstack/react-query'
import { Switch } from '@/components/ui/switch.tsx'
import { useAction } from '@/lib/api.ts'
import { plume, viaShell } from '@/lib/plume.ts'
import { Row, Section } from './section.tsx'

/** 只管眼前这台电脑的。用浏览器打开时没有，旧的应用里也没有。 */
export function Computer() {
  const { isHost, openAtLogin } = plume!
  const { data: isOn } = useQuery({ queryKey: ['open-at-login'], queryFn: () => viaShell(openAtLogin!.isOn()) })
  const { run, isPending } = useAction()
  return (
    <Section id="computer" title="这台电脑">
      <Row
        label="开机启动"
        notes={
          <>
            <p>登录这台电脑时自动打开 Plume{isHost && '，留在后台，不弹出窗口'}。</p>
            {isHost && isOn === false && <p>现在关着，电脑重启以后要自己打开 Plume，同事才连得上。</p>}
          </>
        }
      >
        <Switch
          aria-label="开机启动"
          checked={isOn ?? false}
          disabled={isOn === undefined || isPending}
          onCheckedChange={(isOn) => run(() => viaShell(openAtLogin!.turn(isOn)))}
        />
      </Row>
    </Section>
  )
}
