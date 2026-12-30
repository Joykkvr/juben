import { api } from '@juben/contract'
import type { HostStatus } from '@juben/contract'
import { Button } from '@/components/ui/button.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatBytes, formatMoment, formatTitles } from '@/lib/format.ts'
import { plume, viaShell } from '@/lib/plume.ts'
import { Row, Section } from './section.tsx'

/** 剩得比这还少就提醒。放更新包、更新前留副本，一次就要一两个 GB。 */
const LOW_DISK_BYTES = 5e9

const Path = ({ children }: { children: string }) => (
  <span className="font-mono text-[13px] text-muted-foreground wrap-anywhere">{children}</span>
)

/** 剧本和备份放在主机的哪里，还放得下多少。 */
export const Storage = ({ status: { disk, backup } }: { status: HostStatus }) => (
  <Section id="storage" title="存储">
    <Row
      label="剧本存放"
      notes={
        <>
          <Path>{disk.directory}</Path>
          <p>
            还剩 {formatBytes(disk.freeBytes)}，共 {formatBytes(disk.totalBytes)}
          </p>
          {disk.freeBytes < LOW_DISK_BYTES && (
            <p className="text-destructive">硬盘快满了。满了以后写的内容会存不进去，请在主机上清理一下。</p>
          )}
        </>
      }
    />
    <Backup backup={backup} />
  </Section>
)

function Backup({ backup }: { backup: HostStatus['backup'] }) {
  const { directory, isSameDisk, isRunning, last, failure } = backup
  const { run, isPending } = useAction()
  return (
    <Row
      label="自动备份"
      notes={
        <>
          <Path>{directory}</Path>
          <p>
            每天凌晨 3 点做一次，留最近 30 天的。
            {last ? `最近一次是${formatMoment(last.at)}` : '还没有备份过'}
            {last && last.directory !== directory && `，在原来的位置 ${last.directory}`}。
          </p>
          {last && last.missingImages > 0 && (
            <p className="text-destructive">有 {last.missingImages} 张图片在主机上找不到或者坏了，没有备份到。</p>
          )}
          {last && last.damagedScripts.length > 0 && (
            <>
              <p className="text-destructive">
                {formatTitles(last.damagedScripts)}的内容坏了，打不开。以前的备份都先留着，没有清理。
              </p>
              <p>
                在另一台电脑的 Plume
                里选「从备份恢复」，恢复坏掉以前那一天的，把这份剧本导出来，再导入到这里。坏了的移到回收站，下次备份就不再提醒。
              </p>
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
            <p>Windows 的 C 盘、D 盘常常是同一块硬盘，那样硬盘坏了还是会一起丢。请确认这里是另外一块。</p>
          )}
          {!plume?.isHost && <p>要换位置，请在主机那台电脑上的 Plume 里打开这一页。</p>}
        </>
      }
    >
      <Button size="sm" disabled={isRunning || isPending} onClick={() => run(() => call(api.backUp))}>
        {isRunning ? '正在备份…' : '立即备份'}
      </Button>
      {plume?.isHost && (
        <Button size="sm" disabled={isPending} onClick={() => run(() => viaShell(plume!.chooseBackupPlace()))}>
          换个位置…
        </Button>
      )}
    </Row>
  )
}
