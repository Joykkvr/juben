import { api } from '@juben/contract'
import type { HostStatus } from '@juben/contract'
import type { ReactNode } from 'react'
import { Avatar } from '@/components/avatar.tsx'
import { CopyButton } from '@/components/copy-button.tsx'
import { SettingsShell } from '@/components/settings-shell.tsx'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatBytes, formatMoment, formatTitles } from '@/lib/format.ts'
import { useHostStatus } from '@/lib/host.ts'
import { plume, viaShell } from '@/lib/plume.ts'

const REFRESH_MS = 5_000
/** 剩得比这还少就提醒。放更新包、更新前留副本，一次就要一两个 GB。 */
const LOW_DISK_BYTES = 5e9

/** 管理员在这里看主机那台电脑现在怎么样。 */
export function HostPage() {
  const status = useHostStatus(REFRESH_MS)
  return (
    <SettingsShell title="主机状态">
      <ListState query={status} isEmpty={false} empty={null}>
        {status.data && (
          <>
            <Machine status={status.data} />
            <Online people={status.data.online} />
          </>
        )}
      </ListState>
    </SettingsShell>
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

function Machine({ status: { addresses, lastSave, unsaved, disk, backup } }: { status: HostStatus }) {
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
        <p>{lastSave ? `${formatMoment(lastSave.at)}，「${lastSave.title}」` : '还没有写过剧本。'}</p>
        {unsaved.map(({ id, title, reason }) => (
          <p key={id} className="text-destructive">
            「{title}」现在存不进去：{reason}。主机会一直重试，存好之前先别退出。
          </p>
        ))}
      </Row>
      <Backup backup={backup} />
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

function Backup({ backup }: { backup: HostStatus['backup'] }) {
  const { directory, isSameDisk, isRunning, last, failure } = backup
  const { run, isPending } = useAction()
  return (
    <Row label="最近一次备份">
      <p>
        {last ? formatMoment(last.at) : '还没有备份过。'}
        {last && last.directory !== directory && `，在原来的位置 ${last.directory}`}
      </p>
      {last && last.missingImages > 0 && (
        <p className="text-destructive">有 {last.missingImages} 张图片在主机上找不到或者坏了，没有备份到。</p>
      )}
      {last && last.damagedScripts.length > 0 && (
        <>
          <p className="text-destructive">
            {formatTitles(last.damagedScripts)}的内容坏了，打不开。以前的备份都先留着，没有清理。
          </p>
          <Hint>在另一台电脑的 Plume 里选「从备份恢复」，恢复坏掉以前那一天的，把这份剧本导出来，再导入到这里。</Hint>
          <Hint>坏了的移到回收站，下次备份就不再提醒。</Hint>
        </>
      )}
      {failure && (
        <p className="text-destructive">
          {formatMoment(failure.at)} 没有做成：{failure.reason}主机隔 10 分钟会再试一次。
        </p>
      )}
      {isSameDisk && (
        <p className="text-warning">备份和剧本在同一块硬盘上，硬盘坏了会一起丢。请换到移动硬盘或 NAS 上。</p>
      )}
      {/* 主机只看得出是不是同一个盘符。 */}
      {!isSameDisk && /^[a-z]:/i.test(directory) && (
        <Hint>Windows 的 C 盘、D 盘常常是同一块硬盘，那样硬盘坏了还是会一起丢。请确认这里是另外一块。</Hint>
      )}
      <Hint>每天凌晨 3 点做一次，留最近 30 天的，存在主机的 {directory}</Hint>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={isRunning || isPending} onClick={() => run(() => call(api.backUp))}>
          {isRunning ? '正在备份…' : '立即备份'}
        </Button>
        {plume?.isHost ? (
          <Button size="sm" disabled={isPending} onClick={() => run(() => viaShell(plume!.chooseBackupPlace()))}>
            换个位置…
          </Button>
        ) : (
          <Hint>要换位置，请在主机那台电脑上的 Plume 里打开这一页。</Hint>
        )}
      </div>
    </Row>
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
