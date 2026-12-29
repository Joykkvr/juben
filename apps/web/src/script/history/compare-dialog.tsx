import { api } from '@juben/contract'
import { compareScripts, nearChanges, scriptSchema } from '@juben/script'
import type { Change, Comparison, TextPart } from '@juben/script'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { ListState } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Field, Select } from '@/components/ui/input.tsx'
import { call } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { formatDateTime } from '@/lib/format.ts'
import type { Opened } from '../editor/editor.ts'
import { nameOf } from './history.ts'
import type { Version } from './history.ts'

const NOW = 'now'

const useVersionDoc = (id: string) =>
  useQuery({
    queryKey: ['version', id],
    queryFn: async () => scriptSchema.nodeFromJSON((await call(api.version, { params: { id } })).doc),
    enabled: id !== NOW,
    staleTime: Infinity,
  })

interface CompareDialogProps {
  opened: Opened
  versions: readonly Version[]
  /** 一开始拿哪个版本和现在比。 */
  start: string
  /** 不能编辑的人没有。 */
  onRestore?: (version: Version) => void
  onClose: () => void
}

export function CompareDialog({ opened, versions, start, onRestore, onClose }: CompareDialogProps) {
  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(NOW)
  // 打开那一刻的内容。别人接着写也不跟着变，不然正看着的地方会跳。
  const [now] = useState(() => opened.editor.editor.state.doc)
  const old = useVersionDoc(from)
  const next = useVersionDoc(to)
  const [before, after] = [old.data, to === NOW ? now : next.data]
  const comparison = useMemo(() => (before && after ? compareScripts(before, after) : null), [before, after])

  const chosen = versions.find(({ id }) => id === from)
  const query = {
    data: comparison,
    isPending: !comparison,
    isError: old.isError || next.isError,
    refetch: () => void [old, next].forEach((one) => one.isError && one.refetch()),
  }
  const options = versions.map((version) => (
    <option key={version.id} value={version.id}>
      {formatDateTime(version.at)} {nameOf(version)}
    </option>
  ))
  return (
    <Dialog onClose={onClose} title="对比版本" className="h-[85vh] max-w-3xl content-start">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3">
        <Field label="从">
          {(props) => (
            <Select {...props} value={from} onChange={(event) => setFrom(event.target.value)}>
              {options}
            </Select>
          )}
        </Field>
        <Field label="到">
          {(props) => (
            <Select {...props} value={to} onChange={(event) => setTo(event.target.value)}>
              <option value={NOW}>现在的内容</option>
              {options}
            </Select>
          )}
        </Field>
        {onRestore && chosen && <Button onClick={() => onRestore(chosen)}>恢复到左边这个</Button>}
      </div>
      <ListState query={query} isEmpty={comparison?.groups.length === 0} empty="两边的内容一样。">
        {comparison && <Changes comparison={comparison} />}
      </ListState>
    </Dialog>
  )
}

function Changes({ comparison: { groups, added, removed, moved, changed } }: { comparison: Comparison }) {
  const counts = [
    ['新增', added],
    ['删除', removed],
    ['移动', moved],
    ['改动', changed],
  ] as const
  const summary = counts.flatMap(([name, count]) => (count > 0 ? `${name} ${count} 镜` : [])).join(' · ')
  return (
    <>
      <p className="text-[13px] tabular-nums">{summary || '镜头没有变化'}</p>
      {groups.map(({ title, changes }) => (
        <section key={changes[0]!.key} aria-label={title}>
          <h3 className="pb-2 font-medium">{title}</h3>
          <ul>
            {changes.map((change) => (
              <ChangeRow key={change.key} change={change} />
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

const KINDS: Record<Change['kind'], { name: string; color: string }> = {
  added: { name: '新增', color: 'text-success' },
  removed: { name: '删除', color: 'text-destructive' },
  changed: { name: '改动', color: 'text-warning' },
  same: { name: '移动', color: 'text-muted-foreground' },
}

function ChangeRow({ change: { title, kind, movedFrom, formatOnly, details, hint } }: { change: Change }) {
  const { name, color } = KINDS[kind]
  return (
    <li className="grid gap-1 border-t py-2.5 text-[13px] leading-relaxed">
      <p className="flex flex-wrap gap-x-3">
        <b className="font-medium">{title}</b>
        <span className={color}>{name}</span>
        {movedFrom && <span className="text-muted-foreground">原来在 {movedFrom}</span>}
        {formatOnly && <span className="text-muted-foreground">字没变，只改了格式</span>}
      </p>
      {hint && <p className="truncate text-muted-foreground">{hint}</p>}
      {details.map(({ label, parts }) => (
        <div key={label} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3">
          <span className="text-muted-foreground">{label}</span>
          <p className="wrap-anywhere whitespace-pre-wrap">
            {nearChanges(parts).map((part, i) => (
              <Part key={i} part={part} />
            ))}
          </p>
        </div>
      ))}
    </li>
  )
}

/** 除了颜色，还用下划线和删除线区分。只加了、只删了换行时，用「↵」让它看得见。 */
function Part({ part: { type, text } }: { part: TextPart }) {
  if (type === 'same') return text
  const Tag = type === 'added' ? 'ins' : 'del'
  return (
    <Tag className={cn(type === 'added' ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive')}>
      {text.replaceAll('\n', '↵\n')}
    </Tag>
  )
}
