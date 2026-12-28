import { Add01Icon, ArrowLeft01Icon, FileImportIcon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { api, scriptTitle, STATUS_LABELS } from '@juben/contract'
import type { Script } from '@juben/contract'
import { formatTotal } from '@juben/script'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Link, useLocation } from 'wouter'
import { askText } from '@/components/ask.tsx'
import { ListState, Shell } from '@/components/shell.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Icon } from '@/components/ui/icon.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Menu, MenuItem, SubMenu } from '@/components/ui/menu.tsx'
import { call, useAction } from '@/lib/api.ts'
import { formatDateTime } from '@/lib/format.ts'
import { useSignedIn } from '@/lib/me.ts'
import { ImportDialog } from './import-dialog.tsx'

export function ScriptsPage({ projectId }: { projectId: string }) {
  const canEdit = useSignedIn().user.role !== 'viewer'
  const [, navigate] = useLocation()
  const [search, setSearch] = useState('')
  const [isImporting, setImporting] = useState(false)
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => call(api.projects) })
  const scripts = useQuery({
    queryKey: ['scripts', projectId],
    queryFn: () => call(api.scripts, { params: { id: projectId } }),
  })
  const shown = (scripts.data ?? []).filter(({ title }) => title.includes(search.trim()))
  const { run } = useAction()

  const create = async () => {
    const title = await askText({ title: '新建剧本', text: { label: '剧本名', schema: scriptTitle }, action: '新建' })
    if (!title) return
    run(async () => {
      const script = await call(api.createScript, { body: { projectId, title } })
      navigate(`/scripts/${script.id}`)
    })
  }

  return (
    <Shell
      title={
        <>
          <Button asChild variant="ghost" size="icon">
            <Link href="/" aria-label="回到项目">
              <Icon icon={ArrowLeft01Icon} />
            </Link>
          </Button>
          <span className="truncate">{projects.data?.find(({ id }) => id === projectId)?.name}</span>
        </>
      }
      actions={
        <>
          <Input
            aria-label="搜索剧本"
            placeholder="搜索"
            className="w-44"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {canEdit && (
            <>
              <Button onClick={() => setImporting(true)}>
                <Icon icon={FileImportIcon} />
                导入
              </Button>
              <Button variant="primary" onClick={create}>
                <Icon icon={Add01Icon} />
                新建剧本
              </Button>
            </>
          )}
        </>
      }
    >
      <ListState
        query={scripts}
        isEmpty={shown.length === 0}
        empty={
          search ? '没有找到这个名字的剧本' : canEdit ? '还没有剧本，可以新建，也可以导入现有的 Markdown' : '还没有剧本'
        }
      >
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((script) => (
            <ScriptRow key={script.id} script={script} canEdit={canEdit} projects={projects.data ?? []} />
          ))}
        </ul>
      </ListState>
      {isImporting && (
        <ImportDialog
          projectId={projectId}
          onClose={() => setImporting(false)}
          onDone={(id) => navigate(`/scripts/${id}`)}
        />
      )}
    </Shell>
  )
}

interface ScriptRowProps {
  script: Script
  canEdit: boolean
  projects: { id: string; name: string }[]
}

function ScriptRow({ script, canEdit, projects }: ScriptRowProps) {
  const { run } = useAction()
  const ref = { params: { id: script.id } }
  const others = projects.filter(({ id }) => id !== script.projectId)

  const rename = async () => {
    const title = await askText({
      title: '改剧本名',
      text: { label: '剧本名', initial: script.title, schema: scriptTitle },
      action: '保存',
    })
    if (title) run(() => call(api.updateScript, { ...ref, body: { title } }))
  }
  const trash = () =>
    run(async () => {
      await call(api.trashScript, ref)
      toast('剧本已放进回收站', {
        action: {
          label: '撤销',
          onClick: () => run(() => call(api.restore, { body: { type: 'script', id: script.id } })),
        },
      })
    })

  return (
    <li className="flex items-center gap-2 pr-3 first:rounded-t-lg last:rounded-b-lg hover:bg-secondary/50">
      <Link href={`/scripts/${script.id}`} className="grid min-w-0 flex-1 gap-1 py-3 pl-4">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{script.title}</span>
          <span className="shrink-0 rounded-md bg-secondary px-1.5 text-xs leading-5 text-muted-foreground">
            {STATUS_LABELS[script.status]}
          </span>
        </span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {script.segmentCount} 格 · {script.shotCount} 镜 · {formatTotal(script.totalTenths)} 秒
        </span>
      </Link>
      <span className="shrink-0 text-right text-[13px] text-muted-foreground">
        {script.updatedBy}
        <br />
        {formatDateTime(script.updatedAt)}
      </span>
      {canEdit && (
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label={`${script.title} 的更多操作`}>
              <Icon icon={MoreHorizontalIcon} />
            </Button>
          }
        >
          <MenuItem onSelect={rename}>改名</MenuItem>
          <MenuItem onSelect={() => run(() => call(api.copyScript, ref))}>复制</MenuItem>
          {others.length > 0 && (
            <SubMenu label="移到别的项目">
              {others.map(({ id, name }) => (
                <MenuItem
                  key={id}
                  onSelect={() => run(() => call(api.updateScript, { ...ref, body: { projectId: id } }))}
                >
                  {name}
                </MenuItem>
              ))}
            </SubMenu>
          )}
          <MenuItem danger onSelect={trash}>
            删除
          </MenuItem>
        </Menu>
      )}
    </li>
  )
}
