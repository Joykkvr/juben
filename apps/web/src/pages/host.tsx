import { api } from '@juben/contract'
import type { HostStatus } from '@juben/contract'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Avatar } from '@/components/avatar.tsx'
import { CopyButton } from '@/components/copy-button.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { call } from '@/lib/api.ts'
import { formatBytes, formatClock, formatDay } from '@/lib/format.ts'

const REFRESH_MS = 5_000
/** 剩得比这还少就提醒。放升级包、升级前留副本，一次就要一两个 GB。 */
const LOW_DISK_BYTES = 5e9

/** 管理员在这里看主机那台电脑现在怎么样。 */
export function HostPage() {
  const status = useQuery({ queryKey: ['host'], queryFn: () => call(api.hostStatus), refetchInterval: REFRESH_MS })
  return (
    <Shell title="主机状态">
      <ListState query={status} isEmpty={false} empty={null}>
        {status.data && (
          <>
            <Machine status={status.data} />
            <Online people={status.data.online} />
          </>
        )}
      </ListState>
    </Shell>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-4">
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="grid min-w-60 flex-1 gap-1 wrap-anywhere">{children}</dd>
    </div>
  )
}

const Hint = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted-foreground">{children}</p>

function Machine({ status: { addresses, lastSave, unsaved, disk } }: { status: HostStatus }) {
  return (
    <dl className="divide-y rounded-lg border bg-card">
      <Row label="地址">
        {addresses.map((address) => (
          <div key={address} className="-my-1.5 flex items-center gap-2">
            <span className="tabular-nums">{address}</span>
            <CopyButton text={address} size="sm" variant="ghost" />
          </div>
        ))}
        {addresses.length > 0 ? (
          <Hint>
            同事的 Plume 连不上主机时，请对方填这个地址。
            {addresses.length > 1 && '主机有几个地址，第一个打不开就换下一个。'}
          </Hint>
        ) : (
          <p className="text-destructive">主机没有连上网络，同事现在连不进来。</p>
        )}
      </Row>
      <Row label="最近一次保存">
        <p>
          {lastSave
            ? `${formatDay(lastSave.at)} ${formatClock(new Date(lastSave.at))}，「${lastSave.title}」`
            : '还没有写过剧本。'}
        </p>
        {unsaved.map(({ id, title, reason }) => (
          <p key={id} className="text-destructive">
            「{title}」现在存不进去：{reason}。主机会一直重试，存好之前先别退出。
          </p>
        ))}
      </Row>
      <Row label="最近一次备份">
        <p className="text-warning">还没有自动备份，重要的剧本请随时导出一份留底。</p>
      </Row>
      <Row label="剩余空间">
        <p>
          还剩 {formatBytes(disk.freeBytes)}，共 {formatBytes(disk.totalBytes)}
        </p>
        {disk.freeBytes < LOW_DISK_BYTES && (
          <p className="text-destructive">硬盘快满了。满了以后写的内容会存不进去，请在主机上清理一下。</p>
        )}
        <Hint>剧本和图片存在主机的 {disk.directory}</Hint>
      </Row>
    </dl>
  )
}

function Online({ people }: { people: HostStatus['online'] }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 font-medium">在线 {people.length} 人</h2>
      <ul className="divide-y rounded-lg border bg-card">
        {people.map(({ scripts, ...person }) => (
          <li key={person.id} className="flex items-center gap-3 px-4 py-3">
            <Avatar person={person} />
            <span className="shrink-0 font-medium">{person.name}</span>
            <span className="ml-auto min-w-0 truncate text-[13px] text-muted-foreground">
              {scripts.length > 0 ? `正开着${scripts.map((title) => `「${title}」`).join('')}` : '没有打开剧本'}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[13px] text-muted-foreground">关掉窗口的人，过两三分钟才从这里消失。</p>
    </section>
  )
}
