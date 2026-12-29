import { Bookmark02Icon } from '@hugeicons/core-free-icons'
import { api, versionName } from '@juben/contract'
import type { HistoryItem } from '@juben/contract'
import { useState } from 'react'
import { useStore } from 'zustand'
import { askConfirm, askText } from '@/components/ask.tsx'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { call, useAction } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatClock, formatDateTime, formatDay } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import type { Opened } from '../editor/editor.ts'
import { isEditable, writersOf } from '../session.ts'
import { SidePanel } from '../side-panel.tsx'
import { CompareDialog } from './compare-dialog.tsx'
import { nameOf, sayEvent, useHistory } from './history.ts'
import type { Version } from './history.ts'

interface HistoryPanelProps {
  scriptId: string
  opened: Opened
  onClose: () => void
}

/** 存下的版本和谁做过什么，从新到旧，按天分开。 */
export function HistoryPanel({ scriptId, opened, onClose }: HistoryPanelProps) {
  const query = useHistory(scriptId)
  const canEdit = useStore(opened.session.store, isEditable)
  const isApproved = useStore(opened.session.store, ({ status }) => status === 'approved')
  const { role } = useSignedIn().user
  const [comparing, setComparing] = useState<string | null>(null)
  const { run } = useAction()

  const items = query.data ?? []
  const versions = items.filter((item) => item.type === 'version')
  const days = new Map<string, HistoryItem[]>()
  for (const item of items) days.set(formatDay(item.at), [...(days.get(formatDay(item.at)) ?? []), item])

  const save = async () => {
    const name = await askText({
      title: '存一个版本',
      description: '把剧本现在的样子存下来，以后可以拿来对比，也可以恢复成这样。',
      text: { label: '版本名', schema: versionName },
      action: '保存',
    })
    if (name) run(() => call(api.saveVersion, { params: { id: scriptId }, body: { name } }))
  }
  const restore = async (version: Version) => {
    const writers = writersOf(opened.session)
    const isSure = await askConfirm({
      title: `恢复到 ${formatDateTime(version.at)} 的「${nameOf(version)}」？`,
      description: (
        <>
          每个人看到的都会换成那时的内容。现在的内容会先存成一个版本，随时能找回来。
          {writers.length > 0 && <p className="mt-2 text-warning">{writers.join('、')}正在写，最好先说一声。</p>}
        </>
      ),
      action: '恢复',
    })
    if (!isSure) return
    setComparing(null)
    run(() => call(api.restoreVersion, { params: { id: version.id } }))
  }

  return (
    <SidePanel title="版本" onClose={onClose}>
      {canEdit && (
        <Button size="sm" className="mb-4 w-full" onClick={save}>
          <Icon icon={Bookmark02Icon} />
          存一个版本
        </Button>
      )}
      {isApproved && role !== 'viewer' && (
        <p className="mb-4 px-1 text-[13px] leading-relaxed text-muted-foreground">
          剧本已批准。管理员退回草稿以后，才能存版本和恢复。
        </p>
      )}
      <ListState
        query={query}
        isEmpty={items.length === 0}
        empty={<p className="px-1 text-[13px] leading-relaxed">还没有版本。写了内容以后会自动存，也可以自己存。</p>}
      >
        <div className="grid gap-5">
          {[...days].map(([day, group]) => (
            <section key={day} aria-label={day} className="grid gap-2">
              <h3 className="px-1 text-[13px] text-muted-foreground">{day}</h3>
              <ol className="grid gap-2">
                {group.map((item) =>
                  item.type === 'version' ? (
                    <VersionRow
                      key={item.id}
                      version={item}
                      onCompare={() => setComparing(item.id)}
                      {...(canEdit ? { onRestore: () => restore(item) } : {})}
                    />
                  ) : (
                    <li key={item.id} className="flex gap-2 px-1 text-[13px] text-muted-foreground">
                      <span className="flex-1">
                        {item.by}
                        {sayEvent(item, versions)}
                      </span>
                      <Clock at={item.at} />
                    </li>
                  ),
                )}
              </ol>
            </section>
          ))}
        </div>
      </ListState>
      {comparing && (
        <CompareDialog
          opened={opened}
          versions={versions}
          start={comparing}
          {...(canEdit ? { onRestore: restore } : {})}
          onClose={() => setComparing(null)}
        />
      )}
    </SidePanel>
  )
}

interface VersionRowProps {
  version: Version
  onCompare: () => void
  /** 不能编辑的人没有。 */
  onRestore?: () => void
}

const VersionRow = ({ version, onCompare, onRestore }: VersionRowProps) => (
  <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-lg border bg-card py-1.5 pr-1.5 pl-3 text-[13px]">
    <span className={cn('truncate font-medium', version.kind === 'approval' && 'text-success')} title={nameOf(version)}>
      {nameOf(version)}
    </span>
    <Clock at={version.at} className="pr-2.5 text-right" />
    <span className="truncate text-muted-foreground">{version.by}</span>
    <span className="text-muted-foreground">
      <Button size="sm" variant="ghost" onClick={onCompare}>
        对比
      </Button>
      {onRestore && (
        <Button size="sm" variant="ghost" onClick={onRestore}>
          恢复
        </Button>
      )}
    </span>
  </li>
)

const Clock = ({ at, className }: { at: string; className?: string }) => (
  <time dateTime={at} title={formatDateTime(at)} className={cn('text-muted-foreground tabular-nums', className)}>
    {formatClock(new Date(at))}
  </time>
)
