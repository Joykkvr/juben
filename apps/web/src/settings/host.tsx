import type { HostStatus } from '@juben/contract'
import { Avatar } from '@/components/avatar.tsx'
import { CopyButton } from '@/components/copy-button.tsx'
import { ListState } from '@/components/shell.tsx'
import { cn } from '@/lib/cn.ts'
import { formatMoment } from '@/lib/format.ts'
import { useHostStatus } from '@/lib/host.ts'
import { HOST_HREF } from '@/lib/hrefs.ts'
import { SettingsLayout } from './layout.tsx'

const REFRESH_MS = 5_000

/** 管理员在这里看主机那台电脑现在怎么样，谁连着。排法照 Atelier 的「网关」。 */
export function HostPage() {
  const status = useHostStatus(REFRESH_MS)
  return (
    <SettingsLayout
      href={HOST_HREF}
      help="剧本都存在这台电脑上，同事的 Plume 连着它。它关机或者退出 Plume 时，大家都打不开剧本。"
    >
      <ListState query={status} isEmpty={false} empty={null}>
        {status.data && (
          <>
            <State status={status.data} />
            <Online people={status.data.online} />
          </>
        )}
      </ListState>
    </SettingsLayout>
  )
}

function State({ status: { addresses, lastSave, unsaved } }: { status: HostStatus }) {
  const isUp = addresses.length > 0
  return (
    <section aria-label="主机" className="divide-y rounded-xl border bg-card">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3 p-5">
        <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', isUp ? 'bg-success' : 'bg-destructive')} />
        <div className="grid min-w-60 flex-1 gap-1.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            主机
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-xs font-normal',
                isUp ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive',
              )}
            >
              {isUp ? '运行中' : '没有连上网络'}
            </span>
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isUp ? (
              <>
                同事的 Plume 连不上主机时，请对方填右边的地址。
                {addresses.length > 1 && '主机有几个地址，第一个打不开就换下一个。'}
              </>
            ) : (
              '同事现在连不进来。请看一下这台电脑的网线或者无线网。'
            )}
          </p>
        </div>
        <ul className="grid gap-1.5">
          {addresses.map((address) => (
            <li key={address} className="flex items-center gap-1 rounded-md bg-secondary/60 py-0.5 pr-0.5 pl-3">
              <span className="font-mono text-[13px]">{address}</span>
              <CopyButton text={address} size="sm" variant="ghost" className="ml-auto" />
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-1 px-5 py-3.5 text-sm wrap-anywhere">
        <p>
          <span className="mr-3 text-muted-foreground">最近一次保存</span>
          {lastSave ? `${formatMoment(lastSave.at)}，「${lastSave.title}」` : '还没有写过剧本。'}
        </p>
        {unsaved.map(({ id, title, reason }) => (
          <p key={id} className="text-destructive">
            「{title}」现在存不进去：{reason}。主机会一直重试，存好之前先别退出。
          </p>
        ))}
      </div>
    </section>
  )
}

const Online = ({ people }: { people: HostStatus['online'] }) => (
  <section aria-labelledby="online" className="space-y-2">
    <h2 id="online" className="px-1 text-xs text-muted-foreground">
      在线 {people.length} 人
    </h2>
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[440px] text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="px-5 py-3 font-normal">成员</th>
            <th className="px-5 py-3 font-normal">开着的剧本</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {people.map(({ scripts, ...person }) => (
            <tr key={person.id}>
              <td className="px-5 py-3">
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Avatar person={person} />
                  {person.name}
                </span>
              </td>
              <td className="px-5 py-3 text-muted-foreground">
                {scripts.length > 0 ? scripts.map((title) => `「${title}」`).join('') : '没有打开剧本'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <p className="px-1 text-xs text-muted-foreground">关掉窗口的人，过两三分钟才从这里消失。</p>
  </section>
)
